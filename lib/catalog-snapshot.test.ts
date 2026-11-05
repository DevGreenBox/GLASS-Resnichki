/**
 * Полнота снимка каталога (аудит E-05): несчитанная карточка — не снятый
 * товар, и корзина по неполному снимку не чистится.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { cardMissed, cartGap, purgeAgainst, snapshotState } from './catalog-snapshot.ts'
import { parseStore } from './store-sync.ts'
import { CURRENCIES } from './i18n.ts'

describe('cardMissed: не прочитали или товара нет', () => {
  it('сбой связи, таймаут, 5xx, лимит ключа — не прочитали', () => {
    for (const code of ['upstream', 'rate', 'not-configured', 'bad-request', 'invalid']) {
      assert.equal(cardMissed({ ok: false, code }), true, code)
    }
  })
  it('404 — товара в админке нет: это ответ, а не дыра', () => {
    assert.equal(cardMissed({ ok: false, code: 'not-found' }), false)
  })
  it('200 с карточкой — прочитали; 200 без тела — читать нечего', () => {
    assert.equal(cardMissed({ ok: true, data: { slug: 'a', name: 'A' } }), false)
    assert.equal(cardMissed({ ok: true, data: null }), true)
    assert.equal(cardMissed({ ok: true }), true)
  })
})

describe('snapshotState: ok и complete', () => {
  const base = { listOk: true, truncated: false, listed: 3, products: 3, missed: 0 }
  it('всё прочитано — полный', () => {
    assert.deepEqual(snapshotState(base), { ok: true, complete: true })
  })
  it('одна карточка не прочитана — ok, но неполный (раньше было ok: true и чистка корзин)', () => {
    assert.deepEqual(snapshotState({ ...base, products: 2, missed: 1 }), { ok: true, complete: false })
  })
  it('карточка 404 или без названия — товара нет, снимок полный', () => {
    assert.deepEqual(snapshotState({ ...base, products: 2, missed: 0 }), { ok: true, complete: true })
  })
  it('список не дочитан или ни одной карточки — не ok и не полный', () => {
    assert.deepEqual(snapshotState({ ...base, listOk: false }), { ok: false, complete: false })
    assert.deepEqual(snapshotState({ ...base, products: 0, missed: 3 }), { ok: false, complete: false })
  })
  it('пустой каталог, прочитанный целиком, — полный', () => {
    assert.deepEqual(snapshotState({ ...base, listed: 0, products: 0 }), { ok: true, complete: true })
  })
  it('товаров больше потолка витрины — хвоста не видели, не полный', () => {
    assert.deepEqual(snapshotState({ ...base, truncated: true }), { ok: true, complete: false })
  })
})

describe('purgeAgainst: корзина чистится только по полному снимку', () => {
  const products = [{ id: 'dune', variants: [{ sku: 'DUNE-1' }] }]
  const raw = JSON.stringify({
    cart: [
      { id: 'dune', variant: 'DUNE-1', qty: 1 },
      { id: 'tulum', variant: 'TLM-11C', qty: 2 },
    ],
    favorites: ['dune', 'tulum'],
  })
  const read = (known: typeof products | null) =>
    parseStore(raw, { currencies: CURRENCIES, countries: ['RU'], known, promo: () => null })

  it('неполный снимок — сверять не с чем: строки и избранное целы', () => {
    const s = read(purgeAgainst({ products, complete: false }))
    assert.equal(s?.cart.length, 2)
    assert.deepEqual(s?.favorites, ['dune', 'tulum'])
  })
  it('полный — снятый товар уходит из корзины и избранного', () => {
    const s = read(purgeAgainst({ products, complete: true }))
    assert.deepEqual(s?.cart.map((l) => l.id), ['dune'])
    assert.deepEqual(s?.favorites, ['dune'])
  })
})

describe('cartGap: корзина и оформление при неполном каталоге (A-19, E-05)', () => {
  it('каталог не прочитан, строки есть — «каталог недоступен», а не «корзина пуста»', () => {
    assert.equal(cartGap(2, 0, false), 'lost')
  })
  it('части строк нечего показать — «часть товаров не загрузилась»', () => {
    assert.equal(cartGap(3, 2, false), 'unread')
  })
  it('всё на месте или каталог полный — сказать нечего', () => {
    assert.equal(cartGap(2, 2, false), null)
    assert.equal(cartGap(0, 0, false), null)
    // По полному снимку строки без товара уже вычищены при чтении хранилища.
    assert.equal(cartGap(2, 0, true), null)
  })
})
