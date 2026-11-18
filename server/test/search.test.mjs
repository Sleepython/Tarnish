import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { FileCache } from '../src/stores/file.ts'
import { MemoryCache } from '../src/stores/browser.ts'
import { ZhihuClient } from '../src/zhihu/client.ts'
import { CombinedRetriever } from '../src/retrievers/index.ts'
import { readCorpus } from '../src/retrievers/local.ts'

function answer(id, score) {
  return { ContentID: id, Title: '测试', ContentType: 'Answer', RankingScore: score,
    VoteUpCount: 4, Url: 'https://example.org/' + id + '?utm_source=test',
    AuthorName: '', ContentText: '<em>' + '词'.repeat(99) + '🌿' + '词'.repeat(350) + '</em>' }
}
const success = Data => Response.json({ Code: 0, Data })

test('首轮凑够五条即停：相关性主导，近分回答优先，两类保留真实赞同数', async () => {
  const queries = []
  const article = (id, score) => ({ ...answer(id, score), ContentType: 'Article', VoteUpCount: 0 })
  const client = new ZhihuClient('fixture', new MemoryCache(), async url => {
    queries.push(new URL(url).searchParams.get('Query'))
    return success({ Items: [article('top', 2), article('near', 1.005), answer('answer', 1),
      article('next', 0.9), answer('last', 0.5), { ...answer('question', 5), ContentType: 'Question' }] })
  })
  const rows = await new CombinedRetriever(client).search('缘分')
  assert.deepEqual(queries, ['缘分 翻译'])
  assert.deepEqual(rows.map(row => row.id), ['top', 'answer', 'near', 'next', 'last'])
  assert.equal(rows[0].type, 'Article')
  assert.equal(rows[0].votes, 0)
})

test('重复引用不计入五条；目标语言参与组词且最多三次', async () => {
  for (const [target, suffixes] of [
    ['en', ['翻译', '英语', '无法翻译']], ['yue', ['翻译', '粤语', '无法翻译']],
    ['zh', ['翻译', '中文', '无法翻译']], ['other', ['翻译', '无法翻译', '什么意思']],
  ]) {
    const queries = []
    const client = new ZhihuClient('fixture', new MemoryCache(), async url => {
      queries.push(new URL(url).searchParams.get('Query'))
      return success({ Items: Array(6).fill(answer('same', 1)) })
    })
    const rows = await new CombinedRetriever(client).search('词', 'zh', target)
    assert.deepEqual(queries, suffixes.map(s => '词 ' + s))
    assert.deepEqual(rows.map(row => row.id), ['same'])
  }
})

test('两次查询按分数合并、去重、截取五条；并发和再次启动复用请求', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'silver-cache-'))
  const directory = pathToFileURL(dir + sep)
  let calls = 0
  const send = async (url, init) => {
    calls++
    const params = new URL(url).searchParams
    assert.equal(init.headers.Authorization, 'Bearer fixture')
    assert.match(init.headers['X-Request-Timestamp'], /^\d{10}$/)
    assert.equal(params.get('Count'), '10')
    if (params.get('Query') === '缘分 翻译')
      return success({ Items: [answer('a', 1), answer('b', 3), answer('c', 2)] })
    assert.equal(params.get('Query'), '缘分 英语')
    return success({ Items: [answer('a', 9), answer('d', 7), answer('e', 6), answer('f', 5)] })
  }
  const create = () => new CombinedRetriever(new ZhihuClient('fixture', new FileCache(directory), send), 'kb')
  try {
    const retriever = create()
    const [rows, concurrent] = await Promise.all([retriever.search('缘分'), retriever.search('缘分')])
    assert.deepEqual(rows.map(r => r.id), ['a', 'd', 'e', 'f', 'b'])
    assert.equal(Array.from(rows[0].excerpt).length, 100)
    assert.equal(Array.from(rows[0].context).length, 400)
    assert.ok(rows[0].excerpt.endsWith('🌿'))
    assert.equal(rows[0].voteUpCount, 4)
    assert.equal(rows[0].votes, 4)
    assert.equal(rows[0].type, 'Answer')
    assert.equal(rows[0].author, '知乎用户')
    assert.match(rows[0].url, /utm_source=/)
    assert.deepEqual(concurrent, rows)
    assert.deepEqual(await create().search('缘分'), rows)
    assert.equal(calls, 2)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('第一个或第二个搜索触发 30001 后立即停止远端请求', async () => {
  for (const stopAt of [1, 2]) {
    let calls = 0
    const client = new ZhihuClient('fixture', new MemoryCache(), async () => {
      calls++
      return calls === stopAt ? Response.json({ Code: 30001 }, { status: 403 })
        : success({ Items: [answer('existing', 1)] })
    })
    const result = await new CombinedRetriever(client, 'kb').search('缘分')
    assert.equal(calls, stopAt)
    assert.deepEqual(result.map(row => row.source), stopAt === 1 ? ['local'] : ['zhihu_search', 'local'])
  }
})

test('普通上游错误降级到 RAG，未知片段不会生成引用', async () => {
  const [entry] = await readCorpus()
  let calls = 0
  const client = new ZhihuClient('fixture', new MemoryCache(), async (url, init) => {
    calls++
    if (new URL(url).pathname.endsWith('zhihu_search')) return new Response('', { status: 502 })
    assert.equal(init.method, 'POST')
    assert.deepEqual(JSON.parse(init.body), { Query: '缘分', KnowledgeBaseIDs: ['kb'], Limit: 5 })
    return success({ Content: [entry.excerpt, '未核对片段'] })
  })
  const result = await new CombinedRetriever(client, 'kb').search('缘分')
  assert.deepEqual(result.map(row => [row.id, row.source]), [[entry.id, 'knowledge']])
  assert.equal(calls, 2)
})

test('无凭据时有匹配则报告 local，无匹配返回空数组', async () => {
  const retriever = new CombinedRetriever()
  assert.equal((await retriever.search('缘分'))[0].source, 'local')
  assert.deepEqual(await retriever.search('no-such-word'), [])
})
