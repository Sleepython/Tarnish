import test from 'node:test'
import assert from 'node:assert/strict'
import { attributionParts, wordLang } from '../src/lib/translation.ts'
test('HTML lang preserves supported languages and maps application other to und',()=>{
 for(const lang of ['zh','yue','ja','it','en'])assert.equal(wordLang(lang),lang)
 assert.equal(wordLang('other'),'und')
})
test('Share attribution protects only whole author names, including generated-looking nicknames',()=>{
 for(const name of ['知乎用户rDNwCy','旺财','A 等 B']){
  const source=`依据：知乎（@${name} 等 3 位答主） · 词典`
  const parts=attributionParts(source,[name,'A'])
  assert.equal(parts.map(p=>p.text).join(''),source)
  assert.deepEqual(parts.filter(p=>p.protected).map(p=>p.text),['@'+name])
 }
 assert.deepEqual(attributionParts('依据：知乎（1 位答主）',['知乎用户']),[{text:'依据：知乎（1 位答主）',protected:false}])
})
