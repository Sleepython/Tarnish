// "other" is an application language code, not a valid HTML language tag.
export const wordLang = (language: string) => language === 'other' ? 'und' : language

// Preserve only the named author in the share attribution; surrounding UI stays translatable.
export function attributionParts(text: string, authors: string[]) {
  const names = [...new Set(authors.map(name => name.trim().replace(/^@+/, '').trim()).filter(Boolean))]
    .sort((a, b) => b.length - a.length)
  const start = text.indexOf('@')
  const name = start < 0 ? undefined : names.find(name => text.startsWith('@' + name, start))
  return name ? [
    { text: text.slice(0, start), protected: false },
    { text: '@' + name, protected: true },
    { text: text.slice(start + name.length + 1), protected: false },
  ] : [{ text, protected: false }]
}
