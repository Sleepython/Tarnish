import { lookupForForge } from './retrievers/dictionary.js'
import type { Lang } from './retrievers/types.js'
const [word, sourceLang, targetLang] = process.argv.slice(2)
const languages = ['zh', 'en', 'yue', 'ja', 'it', 'other']
if (!word?.trim() || !languages.includes(sourceLang) || !languages.includes(targetLang)) {
  console.error('用法：npm run dict -- 词 源语言 目标语言')
  process.exitCode = 1
} else console.log(JSON.stringify(await lookupForForge(word, sourceLang as Lang, targetLang as Lang), null, 2))
