/**
 * Перерисовка ISR или запрос покупательницы (пачка 9а8): по хранилищу Next,
 * а не видно — «не знаю», и каталог читается по-старому.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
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
