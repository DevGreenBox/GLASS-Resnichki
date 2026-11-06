/**
 * Перерисовка ISR или запрос покупательницы (пачка 9а8): по хранилищу Next,
 * а не видно — «не знаю», и каталог читается по-старому.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { createRequire } from 'node:module'
import { liveRender, liveRouteHandler } from './render-mode.ts'

const patched = (store: unknown) => Object.assign(() => {}, { __nextGetStaticStore: () => ({ getStore: () => store }) })

describe('liveRender: ISR или запрос', () => {
  it('сборка и перерисовка ISR (isStaticGeneration) — не запрос', () => {
    assert.equal(liveRender(patched({ isStaticGeneration: true })), false)
  })
  it('динамическая страница или ручка — запрос', () => {
    assert.equal(liveRender(patched({ isStaticGeneration: false })), true)
  })
  it('ручка на запросе — по странице хранилища (/route) и не пререндер; без хука — нет', () => {
    const at = (store: unknown) => Object.assign(() => {}, { __nextGetStaticStore: () => ({ getStore: () => store }) })
    assert.equal(liveRouteHandler(at({ isStaticGeneration: false, page: '/api/checkout/order/route' })), true)
    assert.equal(liveRouteHandler(at({ isStaticGeneration: true, page: '/sitemap.xml/route' })), false)
    assert.equal(liveRouteHandler(at({ isStaticGeneration: false, page: '/[lang]/cart/page' })), false)
    assert.equal(liveRouteHandler(() => {}), false)
  })
  it('вне рендера, без хука Next или без признака — не видно: читать по-старому', () => {
    assert.equal(liveRender(patched(undefined)), null)
    assert.equal(liveRender(patched({})), null)
    assert.equal(liveRender(() => {}), null)
    assert.equal(liveRender(undefined), null)
    // node --test: fetch не подменён.
    assert.equal(liveRender(), null)
  })
})

/*
  Контракт с настоящим Next (ревью 9а8, мелочь 8): тест выше проверяет только
  разбор поддельного хука. Здесь — подменённый `fetch` и хранилище работы из
  установленного `next` (тот же код, что в сборке): если при обновлении Next
  пропадёт `fetch.__nextGetStaticStore` или признак `workStore.isStaticGeneration`
  переименуют или посчитают иначе, это поймает `npm test`, а не одна строка
  `[admik-catalog] не видно…` в журнале прода.
*/
// Модули Next — на верхнем уровне, а не внутри describe (повторное ревью 9а8, мелочь 5): иначе их пропажа
// роняет набор целиком, а сводка пишет «fail 0». Здесь пропажа — отдельный провалившийся тест.
;(globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage ??= AsyncLocalStorage
type Next = {
  patched: ((...a: unknown[]) => unknown) & { __nextGetStaticStore?: () => unknown }
  workAsyncStorage: { run: <T>(store: unknown, fn: () => T) => T }
  store: (page: string, supportsDynamicResponse: boolean) => unknown
}
let next: Next | null = null
let loadError: unknown = null
try {
  // Next берёт AsyncLocalStorage с globalThis (так его ставит сервер Next); без него — заглушка, которая бросает.
  const require = createRequire(import.meta.url)
  const { createPatchedFetcher } = require('next/dist/server/lib/patch-fetch.js')
  const { workAsyncStorage } = require('next/dist/server/app-render/work-async-storage.external.js')
  const { workUnitAsyncStorage } = require('next/dist/server/app-render/work-unit-async-storage.external.js')
  const { createWorkStore } = require('next/dist/server/async-storage/work-store.js')
  next = {
    patched: createPatchedFetcher(globalThis.fetch, { workAsyncStorage, workUnitAsyncStorage }),
    workAsyncStorage,
    store: (page, supportsDynamicResponse) =>
      createWorkStore({ page, renderOpts: { supportsDynamicResponse }, isPrefetchRequest: false, buildId: 'test', previouslyRevalidatedTags: [] }),
  }
} catch (e) {
  loadError = e
}

describe('liveRender против настоящего Next (контракт)', () => {
  it('модули Next, на которые опирается разбор, на месте', () => {
    assert.equal(loadError, null)
  })
  it('подменённый fetch отдаёт своё хранилище работы — то, по которому patch-fetch решает «ждать или фоном»', () => {
    assert.ok(next)
    assert.equal(typeof next.patched.__nextGetStaticStore, 'function')
    assert.equal(next.patched.__nextGetStaticStore?.(), next.workAsyncStorage)
  })
  it('вне отрисовки — «не видно»; пререндер страницы — не запрос; динамический ответ — запрос', () => {
    assert.ok(next)
    const { patched, workAsyncStorage, store } = next
    assert.equal(liveRender(patched), null)
    assert.equal(workAsyncStorage.run(store('/[lang]/cart/page', false), () => liveRender(patched)), false)
    assert.equal(workAsyncStorage.run(store('/[lang]/cart/page', true), () => liveRender(patched)), true)
  })
  it('повторное ревью: ручка на запросе узнаётся (там кэш данных держал бы ответ), страница и статическая ручка — нет', () => {
    assert.ok(next)
    const { patched, workAsyncStorage, store } = next
    assert.equal(workAsyncStorage.run(store('/api/checkout/quote/route', true), () => liveRouteHandler(patched)), true)
    assert.equal(workAsyncStorage.run(store('/[lang]/cart/page', true), () => liveRouteHandler(patched)), false)
    assert.equal(workAsyncStorage.run(store('/sitemap.xml/route', false), () => liveRouteHandler(patched)), false)
    assert.equal(liveRouteHandler(patched), false)
  })
})
