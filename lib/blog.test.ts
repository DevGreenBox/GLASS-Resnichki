/**
 * Лента блога при сбое админки (аудит E-14, пачка 9б): пустой список, а не
 * старый файл и не рамки-заготовки; повтор — сразу, с коротким сроком кэша,
 * как у каталога. Запуск: `pnpm test`.
 */

import { describe, it, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'

// Модуль читает окружение при загрузке — до импорта.
process.env.ADMIK_BLOG_URL = 'http://127.0.0.1:3001/api/storefront/v1/blog'
delete process.env.ADMIK_CATALOG_TTL
const { getBlogPosts } = await import('./blog.ts')

type Step = Response | Error
let steps: Step[] = []
let asked: number[] = []
let logged: string[] = []

const realFetch = globalThis.fetch
const realError = console.error
globalThis.fetch = (async (_url: unknown, init?: { next?: { revalidate?: number } }) => {
  asked.push(init?.next?.revalidate ?? -1)
  const step = steps.shift()
  if (!step) throw new Error('лишний запрос')
  if (step instanceof Error) throw step
  return step
}) as typeof fetch
console.error = (...args: unknown[]) => {
  logged.push(args.map(String).join(' '))
}
after(() => {
  globalThis.fetch = realFetch
  console.error = realError
})

beforeEach(() => {
  steps = []
  asked = []
  logged = []
})

const post = { slug: 'shoot', date: '2026-10-01', title: { ru: 'Съёмка', en: 'Shoot', ar: 'تصوير' }, blocks: [] }
const ok = (body: unknown) => Response.json(body)

describe('getBlogPosts: сбой админки — пустая лента, а не заготовки', () => {
  it('ответ — записи админки, один запрос со сроком TTL', async () => {
    steps = [ok({ data: [post] })]
    const posts = await getBlogPosts()
    assert.deepEqual(
      posts.map((p) => [p.id, p.title.ru]),
      [['shoot', 'Съёмка']],
    )
    assert.deepEqual(asked, [300])
  })

  it('записей нет (`data: []`) — пусто без повтора: это ответ, а не сбой', async () => {
    steps = [ok({ data: [] })]
    assert.deepEqual(await getBlogPosts(), [])
    assert.deepEqual(asked, [300])
    assert.deepEqual(logged, [])
  })

  it('502, затем ответ — записи со второго запроса; повтор — со сроком 15 с', async () => {
    steps = [new Response('bad gateway', { status: 502 }), ok({ data: [post] })]
    assert.equal((await getBlogPosts()).length, 1)
    assert.deepEqual(asked, [300, 15])
  })

  it('админка лежит и на повтор — пустой список и строка в журнал, без рамок и файла', async () => {
    steps = [new TypeError('fetch failed'), new Response('', { status: 503 })]
    const posts = await getBlogPosts()
    assert.deepEqual(posts, [])
    assert.deepEqual(asked, [300, 15])
    assert.equal(logged.length, 1)
    assert.match(logged[0], /fetch failed.*HTTP 503/)
  })

  it('9а+: лимит ключа (429) — без повтора: второй 429 в том же окне гарантирован', async () => {
    steps = [new Response('', { status: 429, headers: { 'Retry-After': '30' } })]
    assert.deepEqual(await getBlogPosts(), [])
    assert.deepEqual(asked, [300])
    assert.match(logged[0], /HTTP 429; без повтора/)
  })

  it('9а+: отказ ключа или запроса (401, 403, 400, 404) — без повтора', async () => {
    for (const status of [401, 403, 400, 404]) {
      steps = [new Response('', { status })]
      asked = []
      assert.deepEqual(await getBlogPosts(), [])
      assert.deepEqual(asked, [300], String(status))
    }
  })

  it('9а+: админка не ответила за 2,5 с — без повтора, худший случай 2,5 с, а не 5', async () => {
    steps = [new Error('hang')]
    // Этот шаг ждёт, пока витрина сама бросит запрос по своему ожиданию.
    const hang = globalThis.fetch
    globalThis.fetch = ((_url: unknown, init?: { next?: { revalidate?: number }; signal?: AbortSignal }) => {
      asked.push(init?.next?.revalidate ?? -1)
      steps.shift()
      return new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))
    }) as typeof fetch
    try {
      const started = Date.now()
      assert.deepEqual(await getBlogPosts(), [])
      assert.ok(Date.now() - started < 4000)
      assert.deepEqual(asked, [300])
      assert.match(logged[0], /нет ответа за 2500 мс; без повтора/)
    } finally {
      globalThis.fetch = hang
    }
  })

  it('9а8, риск 4: запрос, который наш signal не слышит (Next обновляет протухшую запись без него), — тоже не дольше 2,5 с', async () => {
    const hang = globalThis.fetch
    // Как фоновое обновление Next: signal не передан, ответа нет никогда.
    globalThis.fetch = ((_url: unknown, init?: { next?: { revalidate?: number } }) => {
      asked.push(init?.next?.revalidate ?? -1)
      return new Promise(() => {})
    }) as typeof fetch
    try {
      const started = Date.now()
      assert.deepEqual(await getBlogPosts(), [])
      const took = Date.now() - started
      assert.ok(took >= 2_400 && took < 4_000, `ждали ${took} мс`)
      assert.deepEqual(asked, [300])
      assert.match(logged[0], /нет ответа за 2500 мс; без повтора/)
    } finally {
      globalThis.fetch = hang
    }
  })

  it('200 без ленты (не JSON, нет `data`) — сбой: повтор коротким сроком, затем пусто', async () => {
    steps = [new Response('<html>maintenance</html>', { status: 200 }), ok({ error: 'x' })]
    assert.deepEqual(await getBlogPosts(), [])
    assert.deepEqual(asked, [300, 15])
    assert.match(logged[0], /200 без списка data/)
  })
})
