/**
 * Позиции заказа (аудит A-11): незнакомый slug — «снято с продажи» с
 * названием, а не «проверьте контакты»; причины расчёта — по позициям.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { itemsRefusal, parseItems, quoteIssues } from './checkout-items.ts'
import { CONTENT } from './content.ts'
import { LOCALES } from './i18n.ts'

const catalog = [{ slug: 'dune' }, { slug: 'tulum' }]

describe('parseItems: позиции из тела запроса', () => {
  it('знакомые позиции — как пришли, количество целым', () => {
    assert.deepEqual(parseItems([{ slug: 'dune', sku: 'D-1', qty: 2.7 }], catalog), {
      ok: true,
      items: [{ slug: 'dune', sku: 'D-1', qty: 2 }],
    })
  })
  it('тело не той формы — bad-request', () => {
    for (const raw of [null, 'x', [], [{ slug: 'dune', qty: 0 }], [{ slug: 'dune', qty: 100 }], [{ qty: 1 }], [null]]) {
      assert.deepEqual(parseItems(raw, catalog), { ok: false, code: 'bad-request' }, JSON.stringify(raw))
    }
    assert.deepEqual(parseItems([{ slug: 'x'.repeat(201), qty: 1 }], catalog), { ok: false, code: 'bad-request' })
    assert.deepEqual(parseItems(Array.from({ length: 51 }, () => ({ slug: 'dune', qty: 1 })), catalog), {
      ok: false,
      code: 'bad-request',
    })
  })
  it('slug не из каталога — unknown со всеми такими slug-ами, без повторов (раньше 400 на весь запрос)', () => {
    const raw = [
      { slug: 'dune', sku: 'D-1', qty: 1 },
      { slug: 'gone', sku: 'G-1', qty: 1 },
      { slug: 'gone', sku: 'G-2', qty: 1 },
      { slug: 'old', sku: 'O-1', qty: 3 },
    ]
    assert.deepEqual(parseItems(raw, catalog), { ok: false, code: 'unknown', slugs: ['gone', 'old'] })
  })
  it('мусор в позиции важнее незнакомого slug-а: это ошибка витрины', () => {
    assert.deepEqual(parseItems([{ slug: 'gone', qty: 1 }, { slug: 'dune', qty: -1 }], catalog), {
      ok: false,
      code: 'bad-request',
    })
  })
})

describe('itemsRefusal: что ответить ручке', () => {
  it('незнакомый slug по полному каталогу — 422 unavailable с slug-ами', () => {
    assert.deepEqual(itemsRefusal({ ok: false, code: 'unknown', slugs: ['gone'] }, true), {
      code: 'unavailable',
      status: 422,
      slugs: ['gone'],
    })
  })
  it('по неполному каталогу (E-05) — «магазин не ответил», а не «снято»', () => {
    assert.deepEqual(itemsRefusal({ ok: false, code: 'unknown', slugs: ['gone'] }, false), {
      code: 'upstream',
      status: 502,
    })
  })
  it('тело не той формы — 400, как и было', () => {
    assert.deepEqual(itemsRefusal({ ok: false, code: 'bad-request' }, true), { code: 'bad-request', status: 400 })
  })
})

describe('quoteIssues: причины расчёта по позициям', () => {
  const items = [{ slug: 'dune' }, { slug: 'tulum' }, { slug: 'dune' }, { slug: 'kit' }]
  it('нет остатка и снято — порознь, с slug-ами без повторов', () => {
    assert.deepEqual(
      quoteIssues(
        [
          { index: 0, code: 'out_of_stock' },
          { index: 2, code: 'out_of_stock' },
          { index: 1, code: 'inactive' },
          { index: 3, code: 'variant_not_found' },
        ],
        items,
      ),
      { stock: ['dune'], gone: ['tulum', 'kit'], other: false },
    )
  })
  it('product_not_found — тоже снято', () => {
    assert.deepEqual(quoteIssues([{ index: 1, code: 'product_not_found' }], items), {
      stock: [],
      gone: ['tulum'],
      other: false,
    })
  })
  it('номер вне корзины или незнакомый код — other: общий текст', () => {
    assert.deepEqual(quoteIssues([{ index: 9, code: 'out_of_stock' }], items), { stock: [], gone: [], other: true })
    assert.deepEqual(quoteIssues([{ index: 0, code: 'weird' }], items), { stock: [], gone: [], other: true })
  })
})

describe('тексты A-11', () => {
  for (const lang of LOCALES) {
    it(`${lang}: «снято с продажи» и «нет в наличии» — с местом для названий`, () => {
      const c = CONTENT[lang].checkout
      assert.equal(c.errGoneItems.split('{items}').length, 2)
      assert.equal(c.errStockItems.split('{items}').length, 2)
      // Остаток не называем: админка отдаёт только код.
      assert.doesNotMatch(c.errGoneItems, /\d/)
    })
  }
})
