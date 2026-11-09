/**
 * Перерисовка ISR или запрос покупательницы (пачка 9а8): по той же единице
 * работы Next, по которой `fetch` решает, ждать ли обновления записи кэша.
 *
 * Весь файл — контракт с установленным `next` (тот же код, что в сборке): если
 * при обновлении Next развилку снова перенесут, как 16.4 убрал
 * `workStore.isStaticGeneration`, это поймает `npm test`, а не одна строка
 * `[admik-catalog] не видно…` в журнале прода.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { createRequire } from 'node:module'

// Модули Next — на верхнем уровне, а не внутри describe (повторное ревью 9а8, мелочь 5): иначе их пропажа
// роняет набор целиком, а сводка пишет «fail 0». Здесь пропажа — отдельный провалившийся тест.
// Next берёт AsyncLocalStorage с globalThis при загрузке (так его ставит сервер Next); без него — заглушка, которая
// бросает. Поэтому и lib/render-mode грузится здесь, а не статическим импортом: тот выполнился бы раньше этой строки.
;(globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage ??= AsyncLocalStorage
type Storage = { run: <T>(store: unknown, fn: () => T) => T }
type Next = {
  liveRender: () => boolean | null
  liveRouteHandler: () => boolean
  workAsyncStorage: Storage
  workUnitAsyncStorage: Storage
  createPatchedFetcher: (origin: unknown, o: { workAsyncStorage: unknown; workUnitAsyncStorage: unknown }) => (url: string, init?: unknown) => Promise<Response>
  /** Хранилище работы — как его создают `app-route/module.js` и `app-render.js`. */
  store: (page: string, renderOpts?: Record<string, unknown>) => { pendingRevalidates?: Record<string, unknown> }
  /** Настоящая единица работы запроса (`createRequestStoreForAPI`). */
  requestUnit: () => unknown
}
let next: Next | null = null
let loadError: unknown = null
try {
  const require = createRequire(import.meta.url)
  const { liveRender, liveRouteHandler } = await import('./render-mode.ts')
  const { createPatchedFetcher } = require('next/dist/server/lib/patch-fetch.js')
  const { workAsyncStorage } = require('next/dist/server/app-render/work-async-storage.external.js')
  const { workUnitAsyncStorage } = require('next/dist/server/app-render/work-unit-async-storage.external.js')
  const { createWorkStore } = require('next/dist/server/async-storage/work-store.js')
  const { createRequestStoreForAPI } = require('next/dist/server/async-storage/request-store.js')
  next = {
    liveRender,
    liveRouteHandler,
    workAsyncStorage,
    workUnitAsyncStorage,
    createPatchedFetcher,
    store: (page, renderOpts = {}) =>
      createWorkStore({ page, renderOpts: { experimental: {}, ...renderOpts }, isPrefetchRequest: false, buildId: 'test', previouslyRevalidatedTags: [] }),
    requestUnit: () =>
      createRequestStoreForAPI({ headers: {}, cookies: {} }, new URL('http://127.0.0.1/api/x'), { tags: [], expirationsByCacheKind: new Map() }, undefined, undefined, undefined),
  }
} catch (e) {
  loadError = e
}

/** Единицы работы, которых не создать снаружи: поля — те, что читают `patch-fetch` и `liveRender`. */
const implicitTags = { tags: [], expirationsByCacheKind: new Map() }
const prerenderUnit = { type: 'prerender-legacy', phase: 'render', implicitTags, revalidate: 0xfffffffe, expire: 0xfffffffe, stale: 0xfffffffe, tags: null }

describe('liveRender против настоящего Next (контракт)', () => {
  it('модули Next, на которые опирается разбор, на месте', () => {
    assert.equal(loadError, null)
  })
  it('вне отрисовки — «не видно», и хранилища работы без единицы работы мало', () => {
    assert.ok(next)
    const { liveRender, workAsyncStorage, store } = next
    assert.equal(liveRender(), null)
    assert.equal(workAsyncStorage.run(store('/[lang]/cart/page'), () => liveRender()), null)
  })
  it('настоящая единица работы запроса — запрос; пререндер — не запрос', () => {
    assert.ok(next)
    const { liveRender, workUnitAsyncStorage, requestUnit } = next
    assert.equal(workUnitAsyncStorage.run(requestUnit(), () => liveRender()), true)
    assert.equal(workUnitAsyncStorage.run(prerenderUnit, () => liveRender()), false)
    assert.equal(workUnitAsyncStorage.run({ type: 'prerender' }, () => liveRender()), false)
  })
  it('generateStaticParams — как в Next 16.2: не пререндер (каталог она читает через кэш данных явно)', () => {
    assert.ok(next)
    const { liveRender, workUnitAsyncStorage } = next
    assert.equal(workUnitAsyncStorage.run({ type: 'build-time-generator', functionName: 'generateStaticParams' }, () => liveRender()), true)
  })
  it('внутри unstable_cache — не запрос: его запись должна быть свежей, Next там ждёт обновление', () => {
    assert.ok(next)
    const { liveRender, workUnitAsyncStorage } = next
    assert.equal(workUnitAsyncStorage.run({ type: 'unstable-cache', consumerWillServerCache: true }, () => liveRender()), false)
  })
  it('незнакомая единица работы из будущего Next — не запрос: читать через кэш данных, как до пачки 9а8', () => {
    assert.ok(next)
    const { liveRender, workUnitAsyncStorage } = next
    assert.equal(workUnitAsyncStorage.run({ type: 'новая' }, () => liveRender()), false)
  })
  it('повторное ревью: ручка на запросе узнаётся (там кэш данных держал бы ответ), страница и статическая ручка — нет', () => {
    assert.ok(next)
    const { liveRouteHandler, workAsyncStorage, workUnitAsyncStorage, store, requestUnit } = next
    const inside = (page: string, unit: unknown) =>
      workAsyncStorage.run(store(page), () => workUnitAsyncStorage.run(unit, () => liveRouteHandler()))
    assert.equal(inside('/api/checkout/quote/route', requestUnit()), true)
    assert.equal(inside('/[lang]/cart/page', requestUnit()), false)
    assert.equal(inside('/sitemap.xml/route', prerenderUnit), false)
    assert.equal(liveRouteHandler(), false)
  })
})

/*
  Главное, ради чего всё это: разбор совпадает с тем, как настоящий `fetch` обходится с протухшей записью
  кэша данных (patch-fetch: `willConsumerServerCache(…) && entry.isStale`). Запрос — старая запись сразу и обновление
  в фоне, пререндер — ждёт свежую. Разойдутся — витрина начнёт либо держать покупательницу на чужом обновлении,
  либо класть в копию страницы устаревший каталог.
*/
describe('liveRender и настоящий fetch расходятся не должны', () => {
  const cached = (isStale: boolean) => ({
    isStale,
    value: { kind: 'FETCH', revalidate: 60, data: { headers: {}, body: Buffer.from('старая').toString('base64'), status: 200, url: 'http://admik.test/products' } },
  })
  const cacheWith = (entry: unknown) => ({
    lock: async () => async () => {},
    generateCacheKey: async () => 'ключ',
    get: async () => entry,
    set: async () => {},
  })
  /** Запрос через настоящий подменённый `fetch`: что вернул, сколько раз сходил в сеть и что сказал разбор. */
  async function read(unit: unknown, isStale = true) {
    assert.ok(next)
    const { createPatchedFetcher, workAsyncStorage, workUnitAsyncStorage, store, liveRender } = next
    let origin = 0
    const fetchFn = createPatchedFetcher(
      async () => {
        origin += 1
        return new Response('свежая', { status: 200 })
      },
      { workAsyncStorage, workUnitAsyncStorage },
    )
    const work = store('/[lang]/catalog/page', { incrementalCache: cacheWith(cached(isStale)) })
    return workAsyncStorage.run(work, () =>
      workUnitAsyncStorage.run(unit, async () => {
        const live = liveRender()
        const body = await (await fetchFn('http://admik.test/products', { next: { revalidate: 60 } })).text()
        return { live, body, origin, background: Object.keys(work.pendingRevalidates ?? {}).length }
      }),
    )
  }
  it('запрос: разбор — запрос, fetch отдаёт протухшую запись сразу, а обновление уходит в фон', async () => {
    assert.ok(next)
    const got = await read(next.requestUnit())
    assert.equal(got.live, true)
    assert.equal(got.body, 'старая')
    assert.ok(got.background > 0)
  })
  it('пререндер: разбор — не запрос, fetch ждёт свежую запись, фоновых обновлений нет', async () => {
    const got = await read(prerenderUnit)
    assert.equal(got.live, false)
    assert.equal(got.body, 'свежая')
    assert.equal(got.origin, 1)
  })
  it('свежая запись: в сеть не ходит ни запрос, ни пререндер', async () => {
    assert.ok(next)
    const onRequest = await read(next.requestUnit(), false)
    assert.deepEqual([onRequest.body, onRequest.origin, onRequest.background], ['старая', 0, 0])
    const onPrerender = await read(prerenderUnit, false)
    assert.deepEqual([onPrerender.body, onPrerender.origin], ['старая', 0])
  })
})
