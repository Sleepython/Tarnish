import test from 'node:test'
import assert from 'node:assert/strict'
import { groupBars, groupKey, readVaultFilters, vaultHash, forgeHash, selectVault, targetLabel } from '../src/lib/vault.ts'
const b = (id, front, extra={}) => ({ id, front, frontLang:'en', back:'译词', backLang:'zh', createdAt:'2026-12-01T00:00:00Z', endorse:0, challenge:0, ...extra })
const rows=[b('old',' Presentation ',{back:'演讲',endorse:99}),b('new','presentation',{back:'演示',createdAt:'2026-12-04T00:00:00Z',challenge:3}),b('lang','presentation',{frontLang:'it'}),b('other','cozy',{back:'舒适',endorse:5,challenge:2})]
const defaults=readVaultFilters('')

test('仅混合目标语言的组标注语言，不受当前搜索命中范围影响',()=>{
 const en=b('en','爱',{frontLang:'zh',back:'love',backLang:'en'})
 const ja=b('ja','爱',{frontLang:'zh',back:'愛',backLang:'ja'})
 assert.equal(targetLabel(en,[en,ja]),'英语')
 assert.equal(targetLabel(ja,[en,ja]),'日语')
 assert.equal(targetLabel(en,[en,{...en,id:'another'}]),'')
 const found=selectVault([en,ja],{...defaults,q:'love'})[0]
 assert.equal(targetLabel(found.bar,found.members),'英语')
})
test('按去空格小写原词和源语言分组，跨目标语言不拆组，不改变原数据',()=>{
 const saved=JSON.stringify(rows);const groups=groupBars(rows)
 assert.equal(groups.length,3);assert.deepEqual(groups[0].members.map(b=>b.id),['new','old'])
 assert.notEqual(groupKey(rows[0]),groupKey(rows[2]))
 assert.equal(groupKey(rows[0]),groupKey({...rows[0],backLang:'ja'}))
 assert.equal(JSON.stringify(rows),saved)
})
test('默认最新；搜索可匹配旧译词；按代表单根票数排序，不累计',()=>{
 assert.equal(selectVault(rows,defaults)[0].bar.id,'new')
 assert.equal(selectVault(rows,{...defaults,q:' 演讲 '})[0].bar.id,'old')
 assert.equal(selectVault(rows,{...defaults,q:'PRESENTATION'}).length,2)
 assert.equal(selectVault(rows,{...defaults,sort:'endorse'})[0].bar.id,'other')
 assert.equal(selectVault(rows,{...defaults,sort:'challenge'})[0].bar.id,'new')
})
test('语言、搜索、裂纹条件叠加；不把未裂开的新版作为裂纹代表',()=>{
 const data=[...rows,b('latest','presentation',{createdAt:'2026-12-05T00:00:00Z'})]
 const found=selectVault(data,{...defaults,q:'pres',lang:'en',cracked:true})
 assert.equal(found.length,1);assert.equal(found[0].bar.id,'new');assert.equal(found[0].members.length,3)
 assert.equal(selectVault(rows,{...defaults,lang:'ja'}).length,0)
 assert.equal(selectVault([b('x','x',{endorse:3,challenge:3})],{...defaults,cracked:true}).length,0)
})
test('筛选 URL 往返、非法参数降级、预填保留特殊字符',()=>{
 const f={q:'A&B ? 中文',lang:'ja',sort:'challenge',cracked:true}
 assert.deepEqual(readVaultFilters(vaultHash(f).split('?')[1]),f)
 assert.deepEqual(readVaultFilters('lang=xxx&sort=bad&cracked=yes'),defaults)
 assert.equal(new URLSearchParams(forgeHash('a&b? 空格').split('?')[1]).get('word'),'a&b? 空格')
})
