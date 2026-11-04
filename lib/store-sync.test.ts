/**
 * Корзина и избранное — когда перечитывать их из хранилища браузера: страница
 * разморожена из bfcache (П-1, двойной заказ) или хранилище поменяла другая
 * вкладка (A-15). Запуск: `pnpm test`.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { STORE_KEY, rereadStore } from './store-sync.ts'

/** Корзина до оформления — её помнит страница, замороженная в bfcache. */
const before = JSON.stringify({
  cart: [{ id: 'test-lash-mix', variant: 'TLM-11C', qty: 1 }],
  favorites: [],
  currency: 'RUB',
  country: 'RU',
  promo: null,
  regionAsked: true,
})
/** Она же после заказа: оформление забрало позиции. */
const after = JSON.stringify({ ...JSON.parse(before), cart: [] })

describe('rereadStore: «Назад» на страницу из bfcache', () => {
  it('П-1: страница разморожена, а заказ корзину уже забрал — перечитать', () => {
    assert.equal(rereadStore({ type: 'pageshow', persisted: true }, after, before), after)
  })
  it('обычная загрузка страницы — нет: хранилище и так читается при монтировании', () => {
    assert.equal(rereadStore({ type: 'pageshow', persisted: false }, after, before), null)
  })
  it('пока страница стояла в bfcache, хранилище не менялось — нет: лишней перерисовки не нужно', () => {
    assert.equal(rereadStore({ type: 'pageshow', persisted: true }, before, before), null)
  })
})

describe('rereadStore: хранилище поменяла другая вкладка', () => {
  it('A-15: корзину поменяли в другой вкладке — перечитать', () => {
    assert.equal(rereadStore({ type: 'storage', key: STORE_KEY, local: true }, after, before), after)
  })
  it('хранилище очищено целиком (key: null) и снова заполнено — перечитать', () => {
    assert.equal(rereadStore({ type: 'storage', key: null, local: true }, after, before), after)
  })
  it('чужой ключ — ключи заказов, история просмотра — нет', () => {
    assert.equal(rereadStore({ type: 'storage', key: 'glass.orders.v1', local: true }, after, before), null)
  })
  it('событие sessionStorage — нет: корзина живёт в localStorage', () => {
    assert.equal(rereadStore({ type: 'storage', key: STORE_KEY, local: false }, after, before), null)
  })
  it('в хранилище ровно то, что вкладка уже прочитала или записала, — нет: петли чтения и записи не будет', () => {
    assert.equal(rereadStore({ type: 'storage', key: STORE_KEY, local: true }, after, after), null)
  })
})

describe('rereadStore: хранилище пусто или недоступно', () => {
  it('строки нет — память вкладки не трогаем: корзина без хранилища (приватный режим) не пропадает', () => {
    assert.equal(rereadStore({ type: 'pageshow', persisted: true }, null, before), null)
    assert.equal(rereadStore({ type: 'storage', key: null, local: true }, null, before), null)
  })
  it('вкладка хранилища ещё не видела (seen: null) — перечитать то, что есть', () => {
    assert.equal(rereadStore({ type: 'pageshow', persisted: true }, after, null), after)
  })
})
