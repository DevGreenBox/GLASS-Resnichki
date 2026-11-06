/**
 * Позиции заказа (аудит A-11): незнакомый slug — «снято с продажи» с
 * названием, а не «проверьте контакты»; причины расчёта — по позициям.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { itemsRefusal, parseItems, quoteIssues, stockLeft } from './checkout-items.ts'
import { goneRefusal } from './checkout-pay.ts'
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
  const fate = (map: Record<string, 'read' | 'unread' | 'gone'>) => (slug: string) => map[slug] ?? 'gone'
  it('незнакомый slug, а список и карточки прочитаны — 422 unavailable с slug-ами', () => {
    assert.deepEqual(itemsRefusal({ ok: false, code: 'unknown', slugs: ['gone'] }, fate({})), {
      code: 'unavailable',
      status: 422,
      slugs: ['gone'],
    })
  })
  it('карточку не дочитали (E-05) — «магазин не ответил», а не «снято»', () => {
    assert.deepEqual(itemsRefusal({ ok: false, code: 'unknown', slugs: ['tulum'] }, fate({ tulum: 'unread' })), {
      code: 'upstream',
      status: 502,
    })
  })
  it('9а+: снятый рядом с несчитанной — «снято» про снятый (раньше одна сломанная карточка давала 502 на всё)', () => {
    assert.deepEqual(
      itemsRefusal({ ok: false, code: 'unknown', slugs: ['tulum', 'gone'] }, fate({ tulum: 'unread' })),
      { code: 'unavailable', status: 422, slugs: ['gone'] },
    )
  })
  it('тело не той формы — 400, как и было', () => {
    assert.deepEqual(itemsRefusal({ ok: false, code: 'bad-request' }, fate({})), { code: 'bad-request', status: 400 })
  })
})

describe('goneRefusal: «сняты с продажи» в проверке промокода корзины (пачка 9б)', () => {
  it('422 unavailable — slug-и снятых позиций, а не «магазин не ответил»', () => {
    const refusal = itemsRefusal({ ok: false, code: 'unknown', slugs: ['gone-lash'] }, () => 'gone')
    // Тело — как у errJson ручки расчёта (lib/admik).
    assert.deepEqual(goneRefusal({ error: refusal.code, slugs: refusal.slugs }), ['gone-lash'])
  })
  it('позиции не названы — пустой список: общий «Этих позиций больше нет в продаже»', () => {
    assert.deepEqual(goneRefusal({ error: 'unavailable' }), [])
    assert.deepEqual(goneRefusal({ error: 'unavailable', slugs: [1, 'a'] }), ['a'])
  })
  it('другой отказ или не отказ — undefined: остаются «повторите» и «не ответил»', () => {
    assert.equal(goneRefusal({ error: 'upstream' }), undefined)
    assert.equal(goneRefusal({ error: 'rate', retryAfter: 5 }), undefined)
    assert.equal(goneRefusal(null), undefined)
    assert.equal(goneRefusal('<html>'), undefined)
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

describe('stockLeft: сколько осталось — по `issues[].available` (пачка 10г, Н5)', () => {
  const items = [{ slug: 'dune' }, { slug: 'tulum' }, { slug: 'dune' }, { slug: 'kit' }]
  it('админка назвала остаток — «осталось N» у этой позиции', () => {
    assert.deepEqual(stockLeft([{ index: 1, code: 'out_of_stock', available: 2 }], items), { tulum: 2 })
  })
  it('остатка нет совсем (0), поля нет или не число — без числа: просто «нет в наличии»', () => {
    assert.deepEqual(
      stockLeft(
        [
          { index: 1, code: 'out_of_stock', available: 0 },
          { index: 3, code: 'out_of_stock' },
          { index: 0, code: 'out_of_stock', available: Number.NaN },
        ],
        items,
      ),
      {},
    )
  })
  it('один товар двумя вариантами — число неоднозначно, не пишем (С-3)', () => {
    assert.deepEqual(
      stockLeft(
        [
          { index: 0, code: 'out_of_stock', available: 1 },
          { index: 2, code: 'out_of_stock', available: 3 },
        ],
        items,
      ),
      {},
    )
  })
  it('снято с продажи и номер вне корзины — не остаток', () => {
    assert.deepEqual(
      stockLeft(
        [
          { index: 1, code: 'inactive', available: 5 },
          { index: 9, code: 'out_of_stock', available: 5 },
        ],
        items,
      ),
      {},
    )
  })
  it('дробное — вниз, отрицательное — как «нет»', () => {
    assert.deepEqual(stockLeft([{ index: 1, code: 'out_of_stock', available: 2.7 }], items), { tulum: 2 })
    assert.deepEqual(stockLeft([{ index: 1, code: 'out_of_stock', available: -1 }], items), {})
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
      // Сколько осталось — своим хвостом после названия, с местом для числа (Н5).
      assert.equal(c.stockLeft.split('{n}').length, 2)
    })
  }
})
