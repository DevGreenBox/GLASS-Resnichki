/**
 * Лента блога при сбое админки (аудит E-14, пачка 9б): пустой список, а не
 * старый файл и не рамки-заготовки; повтор — сразу, как у каталога. С пачки
 * 9а8 (после ревью) лента на запросе живёт в памяти процесса: склейка
 * одновременных чтений, окно сбоя, удачная копия при висящей админке,
 * обновление в фоне. Запуск: `pnpm test`.
 */

import { describe, it, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'
import { ReadLog } from './catalog-snapshot.ts'

// Модуль читает окружение при загрузке — до импорта.
process.env.ADMIK_BLOG_URL = 'http://127.0.0.1:3001/api/storefront/v1/blog'
delete process.env.ADMIK_CATALOG_TTL
const { getBlogPosts } = await import('./blog.ts')

type Step = Response | Error
type Init = { next?: { revalidate?: number }; cache?: string; signal?: AbortSignal }
let steps: Step[] = []
/** Как спрашивали: `no-store` — мимо кэша данных (запрос покупательницы), число — срок кэша данных (перерисовка ISR). */
let asked: (string | number)[] = []
let logged: string[] = []

const how = (init?: Init) => init?.next?.revalidate ?? init?.cache ?? '?'
/**
 * Подменённый fetch с хуком хранилища Next (lib/render-mode): `isStaticGeneration`
 * ложно — запрос покупательницы, правда — перерисовка ISR, без хука — «не видно».
 */
type Hooked = typeof fetch & { __nextGetStaticStore?: () => { getStore: () => { isStaticGeneration: boolean } } }
const hooked = (fn: (url: unknown, init?: Init) => Promise<Response>, isStaticGeneration: boolean | null = false): typeof fetch => {
  // Новая функция на каждый вызов: хук не должен перейти к другим подменам.
  const f = ((url: unknown, init?: Init) => fn(url, init)) as unknown as Hooked
  if (isStaticGeneration !== null) f.__nextGetStaticStore = () => ({ getStore: () => ({ isStaticGeneration }) })
  return f
}
const script = async (_url: unknown, init?: Init) => {
  asked.push(how(init))
  const step = steps.shift()
  if (!step) throw new Error('лишний запрос')
  if (step instanceof Error) throw step
  return step
}
const scripted = hooked(script)
/** Висящая админка: ответа нет никогда (и signal она не слышит). */
const silent = hooked((_url: unknown, init?: Init) => {
  asked.push(how(init))
  return new Promise<Response>(() => {})
})

const realFetch = globalThis.fetch
const realError = console.error
globalThis.fetch = scripted
console.error = (...args: unknown[]) => {
  logged.push(args.map(String).join(' '))
}
after(() => {
  globalThis.fetch = realFetch
  console.error = realError
})

/** Память ленты, места фоновых обновлений и журнал — на процесс (lib/process-state): каждому тесту свои. */
const g = globalThis as Record<symbol, unknown>
const reset = () => {
  for (const name of ['blog.reads', 'blog.log-gate', 'admik.refresh-lanes']) delete g[Symbol.for(`glass.${name}`)]
}

beforeEach(() => {
  globalThis.fetch = scripted
  steps = []
  asked = []
  logged = []
  reset()
})

const post = { slug: 'shoot', date: '2026-10-01', title: { ru: 'Съёмка', en: 'Shoot', ar: 'تصوير' }, blocks: [] }
const fresh = { ...post, slug: 'fresh', title: { ru: 'Новая', en: 'New', ar: 'جديد' } }
const ok = (body: unknown) => Response.json(body)
const ids = (posts: { id: string }[]) => posts.map((p) => p.id)
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms))

/** В памяти — удачная копия ленты возрастом `age` мс. */
const remember = (data: unknown[], age: number) => {
  const log = new ReadLog()
  const at = Date.now() - age
  log.answer('/blog', at, data, at)
  g[Symbol.for('glass.blog.reads')] = log
}

describe('getBlogPosts: сбой админки — пустая лента, а не заготовки', () => {
  it('ответ — записи админки, один запрос мимо кэша данных', async () => {
    steps = [ok({ data: [post] })]
    const posts = await getBlogPosts()
    assert.deepEqual(
      posts.map((p) => [p.id, p.title.ru]),
      [['shoot', 'Съёмка']],
    )
    assert.deepEqual(asked, ['no-store'])
  })

  it('записей нет (`data: []`) — пусто без повтора: это ответ, а не сбой', async () => {
    steps = [ok({ data: [] })]
    assert.deepEqual(await getBlogPosts(), [])
    assert.deepEqual(asked, ['no-store'])
    assert.deepEqual(logged, [])
  })

  it('502, затем ответ — записи со второго запроса (повтор сразу)', async () => {
    steps = [new Response('bad gateway', { status: 502 }), ok({ data: [post] })]
    assert.equal((await getBlogPosts()).length, 1)
    assert.deepEqual(asked, ['no-store', 'no-store'])
  })

  it('админка лежит и на повтор — пустой список и строка в журнал, без рамок и файла', async () => {
    steps = [new TypeError('fetch failed'), new Response('', { status: 503 })]
    const posts = await getBlogPosts()
    assert.deepEqual(posts, [])
    assert.equal(asked.length, 2)
    assert.equal(logged.length, 1)
    assert.match(logged[0], /fetch failed.*HTTP 503/)
  })

  it('9а+: лимит ключа (429) — без повтора: второй 429 в том же окне гарантирован', async () => {
    steps = [new Response('', { status: 429, headers: { 'Retry-After': '30' } })]
    assert.deepEqual(await getBlogPosts(), [])
    assert.equal(asked.length, 1)
    assert.match(logged[0], /HTTP 429; без повтора/)
  })

  it('9а+: отказ ключа или запроса (401, 403, 400, 404) — без повтора', async () => {
    for (const status of [401, 403, 400, 404]) {
      reset()
      steps = [new Response('', { status })]
      asked = []
      assert.deepEqual(await getBlogPosts(), [])
      assert.equal(asked.length, 1, String(status))
    }
  })

  it('9а+: админка не ответила за 2,5 с — без повтора, худший случай 2,5 с, а не 5', async () => {
    // Этот шаг ждёт, пока витрина сама бросит запрос по своему ожиданию.
    globalThis.fetch = hooked((_url: unknown, init?: Init) => {
      asked.push(how(init))
      return new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))
    })
    const started = Date.now()
    assert.deepEqual(await getBlogPosts(), [])
    assert.ok(Date.now() - started < 4000)
    assert.equal(asked.length, 1)
    assert.match(logged[0], /нет ответа за 2500 мс; без повтора/)
  })

  it('9а8, риск 4: запрос, который наш signal не слышит (Next обновляет протухшую запись без него), — тоже не дольше 2,5 с', async () => {
    // Как фоновое обновление Next: signal не передан, ответа нет никогда.
    globalThis.fetch = silent
    const started = Date.now()
    assert.deepEqual(await getBlogPosts(), [])
    const took = Date.now() - started
    assert.ok(took >= 2_400 && took < 4_000, `ждали ${took} мс`)
    assert.equal(asked.length, 1)
    assert.match(logged[0], /нет ответа за 2500 мс; без повтора/)
  })

  it('200 без ленты (не JSON, нет `data`) — сбой: повтор сразу, затем пусто', async () => {
    steps = [new Response('<html>maintenance</html>', { status: 200 }), ok({ error: 'x' })]
    assert.deepEqual(await getBlogPosts(), [])
    assert.equal(asked.length, 2)
    assert.match(logged[0], /200 без списка data/)
  })
})

describe('9а8 после ревью: лента в памяти процесса, как каталог на запросе', () => {
  it('лента висит, копии нет: 50 одновременных просмотров — один запрос к админке, у всех «Пока пусто»', async () => {
    globalThis.fetch = silent
    const started = Date.now()
    const all = await Promise.all(Array.from({ length: 50 }, () => getBlogPosts()))
    assert.ok(Date.now() - started < 4_000)
    for (const posts of all) assert.deepEqual(posts, [])
    assert.deepEqual(asked, ['no-store'])
    // Журнал — одна строка, а не пятьдесят.
    assert.equal(logged.length, 1)
  })

  it('окно сбоя: следующий просмотр сразу после сбоя — «Пока пусто» без запроса', async () => {
    steps = [new Response('', { status: 502 }), new Response('', { status: 502 })]
    assert.deepEqual(await getBlogPosts(), [])
    assert.equal(asked.length, 2)
    assert.deepEqual(await getBlogPosts(), [])
    assert.equal(asked.length, 2)
  })

  it('лента висит, есть удачная копия старше срока: 50 просмотров — копия сразу, к админке одно обновление в фоне', async () => {
    remember([post], 400_000)
    globalThis.fetch = silent
    const started = Date.now()
    const all = await Promise.all(Array.from({ length: 50 }, () => getBlogPosts()))
    assert.ok(Date.now() - started < 1_000, 'копия — без ожидания')
    for (const posts of all) assert.deepEqual(ids(posts), ['shoot'])
    await tick()
    assert.deepEqual(asked, ['no-store'])
    assert.deepEqual(logged, [])
  })

  it('лента ожила: копию обновляет фон, следующий просмотр — свежие записи без запроса', async () => {
    remember([post], 400_000)
    steps = [ok({ data: [fresh, post] })]
    assert.deepEqual(ids(await getBlogPosts()), ['shoot'])
    for (let i = 0; i < 50 && asked.length === 0; i++) await tick(5)
    await tick()
    assert.deepEqual(ids(await getBlogPosts()), ['fresh', 'shoot'])
    assert.deepEqual(asked, ['no-store'])
  })

  it('копия моложе срока — без запроса', async () => {
    remember([post], 1_000)
    assert.deepEqual(ids(await getBlogPosts()), ['shoot'])
    assert.deepEqual(asked, [])
  })

  it('перерисовка ISR — через кэш данных, как раньше: срок 300 с, повтор — 15 с', async () => {
    // Хранилище Next с признаком пререндера (lib/render-mode).
    globalThis.fetch = hooked(script, true)
    steps = [new Response('bad gateway', { status: 502 }), ok({ data: [post] })]
    assert.equal((await getBlogPosts()).length, 1)
    assert.deepEqual(asked, [300, 15])
  })

  it('не видно, какой это рендер (нет хука Next), — через кэш данных, как у каталога и реквизитов', async () => {
    globalThis.fetch = hooked(script, null)
    steps = [ok({ data: [post] })]
    assert.equal((await getBlogPosts()).length, 1)
    assert.deepEqual(asked, [300])
  })
})
