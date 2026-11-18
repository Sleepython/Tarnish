import { readFileSync } from 'node:fs'

// OpenCC 字符表只用于匹配字形，输出窗口始终从原文取字。
const parents = new Map<string, string>()
function root(character: string): string {
  const parent = parents.get(character)
  if (!parent || parent === character) return character
  const representative = root(parent)
  parents.set(character, representative)
  return representative
}
for (const file of ['TSCharacters.txt', 'JPShinjitaiCharacters.txt']) {
  const dictionary = readFileSync(new URL('../../data/opencc/' + file, import.meta.url), 'utf8')
  for (const line of dictionary.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue
    const [character, ...variants] = line.trim().split(/\s+/)
    for (const variant of variants) {
      if (Array.from(character).length === 1 && Array.from(variant).length === 1)
        parents.set(root(variant), root(character))
    }
  }
}

function normalize(text: string) {
  return Array.from(text.normalize('NFKC').toLowerCase(), root).join('')
}

export function keywordWindows(text: string, keyword: string) {
  const characters = Array.from(text.trim())
  const offsets: number[] = []
  const normalized = characters.map((character, index) => {
    const part = normalize(character)
    // indexOf 使用 UTF-16 偏移，映射回 Unicode 字符序号后再截取。
    offsets.push(...Array<number>(part.length).fill(index))
    return part
  }).join('')
  const needle = normalize(keyword.trim())
  const position = needle ? normalized.indexOf(needle) : -1
  const first = position < 0 ? 0 : offsets[position]
  const matchedLength = position < 0 ? 0 : offsets[position + needle.length - 1] - first + 1

  function window(length: number) {
    const centered = first - Math.floor(Math.max(0, length - matchedLength) / 2)
    const start = position < 0 ? 0 : Math.max(0, Math.min(centered, characters.length - length))
    return characters.slice(start, start + length).join('')
  }
  return { excerpt: window(100), context: window(400) }
}
