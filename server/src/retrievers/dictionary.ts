import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type Database from 'better-sqlite3'
import type { Lang } from './types.js'
import { boundedDictionaryText, proseEtymology, uncommonSense, specialistSense } from './dictionary-text.js'

export type DictSource = 'wiktionary' | 'cedict'
export interface DictEntry {
  word: string; lang: Lang; senses: string[]; etymology?: string
  translations?: string[]; source: DictSource; url: string
  commonSenses?: string[]
}
export type CandidateSource = 'gloss' | 'wiktionary-translations' | 'wiktionary-reverse' | 'cedict-reverse'
type Translation = { word: string; lang: string; sense?: string; tags?: string[] }
type Sense = { glosses?: string[]; tags?: string[]; raw_tags?: string[]; topics?: string[]; form_of?: { word: string }[]; alt_of?: { word: string }[] }
type Row = { word: string; lang: Lang; senses: string; etymology: string; translations: string }
type Entry = DictEntry & { translationRecords: Translation[] }
export type DictCitation = {
  id: string; source: 'dictionary'; type: 'dictionary'; author: string
  question: string; excerpt: string; context: string; url: string; votes: null
  keywords: string[]; license: string; licenseUrl: string; attribution: string
  role: 'source' | 'character' | 'target'; word: string; lang: Lang
  kind: 'sense' | 'etymology'
}
export interface DictEvidence {
  source: DictEntry[]; characters: DictEntry[]
  candidates: { word: string; via: 'gloss' | 'translation' | 'wiktionary-reverse' | 'cedict-reverse'; candidateSource: CandidateSource; sense?: string }[]
  targets: DictEntry[]; citations: DictCitation[]
  targetGroups?: { candidate: string; entries: DictEntry[] }[]
  candidateMode: 'gloss' | 'translation' | 'unsupported'
}
const routes: Partial<Record<Lang, string[]>> = { en: ['kaikki-en'], zh: ['cedict', 'kaikki-zh'], ja: ['kaikki-ja'], it: ['kaikki-it'] }
const defaultDirectory = fileURLToPath(new URL('../../../data-dictionaries/evidence-sqlite-v22/', import.meta.url))
export function dictionaryVersion() {
  try { return JSON.parse(readFileSync(resolve(process.env.DICT_DIR || defaultDirectory, 'version.json'), 'utf8')).version as string } catch { return 'missing' }
}
const take = boundedDictionaryText
const unique = (values: string[]) => [...new Set(values.map(s => s.trim()).filter(Boolean))]
const publicEntry = ({ translationRecords: _records, ...entry }: Entry): DictEntry => entry

// CEDICT glosses contain usage labels, infinitive markers and classifier metadata.
// Remove notation only; never invent synonyms or pivot through another language.
export function glossCandidates(gloss: string): string[] {
  const parts: string[] = []
  let depth = 0, part = ''
  for (const char of gloss.replace(/^\[[^\]]*\]\s*/, '')) {
    if (char === '(') depth++
    if (char === ')') depth--
    if (depth < 0) return []
    if (char === ';' && depth === 0) { parts.push(part); part = '' } else part += char
  }
  if (depth !== 0) return []
  parts.push(part)
  return parts.flatMap(part => {
    const text = part.trim()
    if (/^(?:CL:|classifier\b|variant of\b|see also\b|see\s)/i.test(text)) return []
    const candidate = text.replace(/^(?:\([^)]*\)\s*)+/, '').replace(/^to\s+/, '')
      .replace(/\s+\([^)]*\)$/, '').trim()
    if (!candidate || /\p{Script=Han}/u.test(candidate)) return []
    // Only heads at the start or immediately after or/comma. Stop at an
    // explanatory clause/preposition; do not search arbitrary words in a gloss.
    const head = candidate.split(/\s+(?:that|which|who|whose|where|when|by|for|with|from|as|in|on|at|of|among|between|to)\b/i)[0]
    return head.split(/\s+or\s+|,/i).map(piece => piece.trim().replace(/^(?:an?|the)\s+/i, ''))
      .filter(piece => /^[a-z][a-z'-]*(?: [a-z][a-z'-]*){0,3}$/i.test(piece))
  })
}

// Native SQLite is lazy loaded; unavailable/corrupt databases fail independently.
export class Dictionary {
  private dbs = new Map<string, Database.Database>()
  constructor(private directory = process.env.DICT_DIR || defaultDirectory) {}
  private async database(name: string) {
    if (this.dbs.has(name)) return this.dbs.get(name)
    let db: Database.Database | undefined
    try {
      const { default: SQLite } = await import('better-sqlite3')
      db = new SQLite(resolve(this.directory, name + '.sqlite'), { readonly: true, fileMustExist: true, timeout: 100 })
      db.pragma('cache_size=-4096'); db.pragma('mmap_size=0'); db.pragma('query_only=ON')
      this.dbs.set(name, db); return db
    } catch { db?.close(); return undefined }
  }
  close() { for (const db of this.dbs.values()) db.close(); this.dbs.clear() }
  private async rows(name: string, word: string, lang: Lang): Promise<Row[]> {
    try {
      return (await this.database(name))?.prepare('SELECT word,lang,senses,etymology,translations FROM entries WHERE lang=? AND word=? ORDER BY rowid LIMIT 32').all(lang, word) as Row[] || []
    } catch { return [] }
  }
  private async variants(word: string, lang: Lang) {
    if (lang !== 'zh') return [word]
    const variants = [word]
    for (const row of await this.rows('cedict', word, 'zh')) {
      try {
        for (const sense of JSON.parse(row.senses) as Sense[])
          if (sense.tags?.includes('orthographic-pair')) for (const alt of sense.alt_of || []) variants.push(alt.word)
      } catch { /* Bad rows do not prevent lookup in another source. */ }
    }
    return unique(variants)
  }
  private async entries(word: string, lang: Lang): Promise<Entry[]> {
    const output: Entry[] = []
    for (const name of routes[lang] || []) {
      const queue = (await this.variants(word.trim(), lang)).map(word => ({ word, depth: 0 }))
      const seen = new Set<string>()
      while (queue.length && seen.size < 12) {
        const term = queue.shift()!
        if (!term.word || seen.has(term.word) || term.depth > 3) continue
        seen.add(term.word)
        let rows = await this.rows(name, term.word, lang)
        // Exact spelling first; never reinterpret an all-uppercase abbreviation.
        if (!rows.length && lang === 'en' && term.word !== term.word.toLowerCase() && term.word !== term.word.toUpperCase())
          rows = await this.rows(name, term.word.toLowerCase(), lang)
        for (const row of rows) {
          try {
            if (lang === 'zh' && name === 'kaikki-zh') {
              const traditional = row.etymology.match(/^\s*Simplified (?:from|form of)\s+([\p{Script=Han}]+)/u)?.[1]
              if (traditional && traditional !== row.word) { queue.push({ word: traditional, depth: term.depth + 1 }); continue }
            }
            const senses = JSON.parse(row.senses) as Sense[]
            const lexical = senses.filter(s => !s.form_of && !s.alt_of)
              .flatMap(s => (s.glosses || []).filter(g => g.trim() && !/__NOTITLECONVERT__|發音和釋義.*請見/.test(g))
                .map(g => ({ gloss: g, tags: [...(s.tags || []), ...(s.raw_tags || [])], topics: s.topics || [] })))
            if (!lexical.length && (senses.some(s => s.form_of?.length) || !row.etymology.trim())) {
              for (const sense of senses) for (const target of sense.form_of || []) queue.push({ word: target.word, depth: term.depth + 1 })
              continue
            }
            const source = name === 'cedict' ? 'cedict' : 'wiktionary'
            const translationRecords = JSON.parse(row.translations) as Translation[]
            const url = source === 'wiktionary' ? 'https://en.wiktionary.org/wiki/' + encodeURIComponent(row.word)
              : 'https://www.mdbg.net/chinese/dictionary?page=worddict&wdrst=0&wdqb=' + encodeURIComponent(row.word)
            const entry: Entry = { word: row.word, lang, source, url,
              senses: unique(lexical.map(s => (s.tags.length ? '[' + s.tags.join(', ') + '] ' : '') + s.gloss)).slice(0, 5),
              commonSenses: unique(lexical.filter(s => !uncommonSense(s.tags) && !specialistSense([...s.tags, ...s.topics])).map(s => s.gloss)).slice(0, 3),
              ...(proseEtymology(row.etymology) ? { etymology: proseEtymology(row.etymology) } : {}), translationRecords }
            const previous = output.find(e => e.word === entry.word && e.source === entry.source)
            if (previous) {
              previous.senses = unique([...previous.senses, ...entry.senses]).slice(0, 5)
              previous.commonSenses = unique([...(previous.commonSenses || []), ...(entry.commonSenses || [])]).slice(0, 3)
              previous.etymology ||= entry.etymology
              previous.translationRecords.push(...translationRecords)
            } else output.push(entry)
          } catch { /* Ignore malformed row JSON, continue to other rows/sources. */ }
        }
      }
    }
    return output
  }
  async lookup(word: string, lang: Lang): Promise<DictEntry | null> {
    return (await this.entries(word, lang)).map(publicEntry)[0] || null
  }
  async reverseWiktionary(word: string, lang: Lang): Promise<{ word: string; sense: string }[]> {
    const matches: { word: string; sense: string }[] = []
    try {
      const db = await this.database('kaikki-en')
      if (!db) return []
      for (const variant of await this.variants(word, lang)) {
        const rows = db.prepare('SELECT e.word,r.sense FROM reverse_translations r JOIN entries e ON e.rowid=r.entry_id WHERE r.lang=? AND r.word=? ORDER BY e.rowid LIMIT 64').all(lang, variant) as { word: string; sense: string }[]
        for (const row of rows) if (!matches.some(m => m.word.toLowerCase() === row.word.toLowerCase()) && (await this.entries(row.word, 'en')).some(e => e.commonSenses?.length)) matches.push(row)
        if (matches.length >= 3) break
      }
    } catch { return [] }
    return matches.slice(0, 3)
  }
  async reverseEnglish(word: string): Promise<{ word: string; sense: string }[]> {
    const normalized = word.trim().toLowerCase()
    const first = normalized.match(/^[a-z]+/)?.[0]
    if (!first) return []
    const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const match = new RegExp('(?<![\\p{L}\\p{N}_])' + escaped + '(?![\\p{L}\\p{N}_])', 'iu')
    const beginning = new RegExp('^' + escaped + '(?![\\p{L}\\p{N}_])', 'iu')
    const matches: { word: string; sense: string; first: boolean; pair: string }[] = []
    try {
      const db = await this.database('cedict')
      if (!db) return []
      const rows = db.prepare('SELECT e.word,e.senses FROM reverse_tokens r JOIN entries e ON e.rowid=r.entry_id WHERE r.token=? ORDER BY e.rowid').iterate(first)
      for (const row of rows as Iterable<{ word: string; senses: string }>) {
        const senses = JSON.parse(row.senses) as Sense[]
        const glosses = senses.flatMap(s => s.glosses || []).filter(g => match.test(g))
        if (!glosses.length) continue
        const sense = glosses.find(g => beginning.test(g.trim())) || glosses[0]
        const variants = senses.filter(s => s.tags?.includes('orthographic-pair')).flatMap(s => s.alt_of?.map(a => a.word) || [])
        const pair = unique([row.word, ...variants]).sort().join('|')
        if (!matches.some(m => m.pair === pair)) {
          matches.push({ word: row.word, sense, first: beginning.test(sense.trim()), pair })
          matches.sort((a, b) => Number(b.first) - Number(a.first))
          matches.splice(3)
        }
        if (matches.length === 3 && matches.every(m => m.first)) break
      }
    } catch { return [] }
    return matches.map(({ word, sense }) => ({ word, sense }))
  }
  async lookupForForge(word: string, sourceLang: Lang, targetLang: Lang): Promise<DictEvidence> {
    const candidateMode = targetLang === 'en' && ['zh', 'ja', 'it'].includes(sourceLang) ? 'gloss'
      : sourceLang === 'en' && ['zh', 'ja', 'it'].includes(targetLang) ? 'translation' : 'unsupported'
    const source = await this.entries(word, sourceLang)
    const candidates: DictEvidence['candidates'] = []
    const add = (value: string, via: DictEvidence['candidates'][number]['via'], sense?: string) => {
      const candidate = value.trim().replace(/\s+/g, ' ')
      if (candidate && candidate.toLowerCase() !== word.trim().toLowerCase() && !candidates.some(c => c.word.toLowerCase() === candidate.toLowerCase()) && candidates.length < 3)
        candidates.push({ word: candidate, via, candidateSource: via === 'translation' ? 'wiktionary-translations' : via, ...(sense ? { sense } : {}) })
    }
    // Direct translations, reverse translations, dictionary-validated gloss heads,
    // then CEDICT reverse. Unsupported language pairs still have source evidence only.
    for (const entry of source) {
      if (candidateMode !== 'unsupported') for (const translation of entry.translationRecords)
        if (translation.lang === targetLang) add(translation.word, 'translation', translation.sense)
    }
    if (candidateMode === 'gloss') {
      for (const match of await this.reverseWiktionary(word, sourceLang)) add(match.word, 'wiktionary-reverse', match.sense)
      for (const entry of source) for (const gloss of entry.senses) for (const value of glossCandidates(gloss)) {
        if (candidates.length >= 3) break
        if ((await this.entries(value, 'en')).some(e => e.senses.length)) add(value, 'gloss', gloss)
      }
    }
    if (sourceLang === 'en' && targetLang === 'zh' && !candidates.length)
      for (const match of await this.reverseEnglish(word)) candidates.push({ ...match, via: 'cedict-reverse', candidateSource: 'cedict-reverse' })
    const characters: Entry[] = []
    if (sourceLang === 'zh' && Array.from(word).length > 1) {
      for (const char of new Set(Array.from(word))) if (/^\p{Script=Han}$/u.test(char))
        characters.push(...(await this.entries(char, 'zh')).filter(e => e.source === 'wiktionary' && (e.senses.length || e.etymology)))
    }
    const targets: Entry[] = []
    const targetGroups: NonNullable<DictEvidence['targetGroups']> = []
    for (const candidate of candidates) {
      const entries = await this.entries(candidate.word, targetLang)
      targets.push(...entries); targetGroups.push({ candidate: candidate.word, entries: entries.map(publicEntry) })
    }
    const citations: DictCitation[] = []
    const evidenceSeen = new Set<string>()
    for (const [role, entries] of [['source', source], ['character', characters], ['target', targets]] as const)
      for (const entry of entries) {
        const texts: { kind: 'sense' | 'etymology'; text: string }[] = []
        if (role !== 'character') for (const sense of entry.senses) texts.push({ kind: 'sense', text: sense })
        if (entry.etymology) texts.push({ kind: 'etymology', text: entry.etymology })
        for (const { kind, text } of texts) {
          const key = JSON.stringify([role, entry.source, entry.word, kind, text])
          if (evidenceSeen.has(key)) continue
          evidenceSeen.add(key)
          citations.push({ id: 'd' + (citations.length + 1), source: 'dictionary', type: 'dictionary',
            author: entry.source === 'wiktionary' ? 'Wiktionary' : 'CC-CEDICT', question: entry.word,
            excerpt: take(text, 100), context: take(text, 400), url: entry.url, votes: null, keywords: [entry.word],
            license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
            attribution: entry.source === 'wiktionary' ? 'Wiktionary contributors · Kaikki / Wiktextract' : 'CC-CEDICT contributors / MDBG',
            role, word: entry.word, lang: entry.lang, kind })
        }
      }
    return { source: source.map(e => ({ ...publicEntry(e), translations: candidateMode === 'translation'
      ? unique(e.translationRecords.filter(t => t.lang === targetLang).map(t => t.word)).slice(0, 3) : undefined })),
      characters: characters.map(publicEntry), targets: targets.map(publicEntry), targetGroups, candidates, candidateMode, citations }
  }
}
export async function lookup(word: string, lang: Lang) {
  const dictionary = new Dictionary()
  try { return await dictionary.lookup(word, lang) } finally { dictionary.close() }
}
export async function lookupForForge(word: string, sourceLang: Lang, targetLang: Lang) {
  const dictionary = new Dictionary()
  try { return await dictionary.lookupForForge(word, sourceLang, targetLang) } finally { dictionary.close() }
}
