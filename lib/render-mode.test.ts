/**
 * Перерисовка ISR или запрос покупательницы (пачка 9а8): по хранилищу Next,
 * а не видно — «не знаю», и каталог читается по-старому.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { createRequire } from 'node:module'
import { liveRender } from './render-mode.ts'

const patched = (store: unknown) => Object.assign(() => {}, { __nextGetStaticStore: () => ({ getStore: () => store }) })

describe('liveRender: ISR или запрос', () => {
  it('сборка и перерисовка ISR (isStaticGeneration) — не запрос', () => {
    assert.equal(liveRender(patched({ isStaticGeneration: true })), false)
  })
  it('динамическая страница или ручка — запрос', () => {
    assert.equal(liveRender(patched({ isStaticGeneration: false })), true)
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
describe('liveRender против настоящего Next (контракт)', () => {
  // Next берёт AsyncLocalStorage с globalThis (так его ставит сервер Next); без него — заглушка, которая бросает.
  ;(globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage ??= AsyncLocalStorage
  const require = createRequire(import.meta.url)
  const { createPatchedFetcher } = require('next/dist/server/lib/patch-fetch.js')
  const { workAsyncStorage } = require('next/dist/server/app-render/work-async-storage.external.js')
  const { workUnitAsyncStorage } = require('next/dist/server/app-render/work-unit-async-storage.external.js')
  const { createWorkStore } = require('next/dist/server/async-storage/work-store.js')
  const patched = createPatchedFetcher(globalThis.fetch, { workAsyncStorage, workUnitAsyncStorage })
  const store = (supportsDynamicResponse: boolean) =>
    createWorkStore({ page: '/[lang]/cart/page', renderOpts: { supportsDynamicResponse }, isPrefetchRequest: false, buildId: 'test', previouslyRevalidatedTags: [] })

  it('подменённый fetch отдаёт своё хранилище работы — то, по которому patch-fetch решает «ждать или фоном»', () => {
    assert.equal(typeof patched.__nextGetStaticStore, 'function')
    assert.equal(patched.__nextGetStaticStore(), workAsyncStorage)
  })
  it('вне отрисовки — «не видно»; пререндер страницы — не запрос; динамический ответ — запрос', () => {
    assert.equal(liveRender(patched), null)
    assert.equal(workAsyncStorage.run(store(false), () => liveRender(patched)), false)
    assert.equal(workAsyncStorage.run(store(true), () => liveRender(patched)), true)
  })
})
