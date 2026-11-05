/**
 * Корзина и избранное — когда перечитывать их из хранилища браузера: страница
 * разморожена из bfcache (П-1, двойной заказ) или хранилище поменяла другая
 * вкладка (A-15). Запуск: `pnpm test`.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { STORE_KEY, dropSent, parseStore, rereadStore } from './store-sync.ts'
import { COUNTRIES, CURRENCIES, LOCALES } from './i18n.ts'
import { CONTENT } from './content.ts'
import { storedPromo } from './checkout-pay.ts'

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

describe('parseStore: испорченное или старое хранилище не роняет витрину и не стирает корзину (E-13)', () => {
  const opts = { currencies: CURRENCIES, countries: COUNTRIES.map((c) => c.code), known: null, promo: storedPromo }
  const LASH = { id: 'arrow-look', variants: [{ sku: 'AL-MIX' }, { sku: 'AL-MIX2' }] }
  const GLUE = { id: 'lash-glue', variants: [{ sku: 'LG-5' }] }
  const parse = (s: unknown, known: (typeof LASH)[] | null = null) =>
    parseStore(typeof s === 'string' ? s : JSON.stringify(s), { ...opts, known })

  it('битый JSON или не объект — `null`: как первое посещение, а не исключение', () => {
    assert.equal(parse('{"cart": [1, 2'), null)
    assert.equal(parse('null'), null)
    assert.equal(parse('[1,2,3]'), null)
    assert.equal(parse('"строка"'), null)
  })

  it('незнакомая или пустая валюта — `null` (цены не NaN и не RangeError); знакомая — как есть', () => {
    assert.equal(parse({ currency: 'GBP' })?.currency, null)
    assert.equal(parse({ currency: '' })?.currency, null)
    assert.equal(parse({ currency: 42 })?.currency, null)
    assert.equal(parse({ currency: 'toString' })?.currency, null)
    assert.equal(parse({ currency: 'AED' })?.currency, 'AED')
  })

  it('страна только из списка витрины', () => {
    assert.equal(parse({ country: 'KZ' })?.country, 'KZ')
    assert.equal(parse({ country: 'XX' })?.country, null)
    assert.equal(parse({ country: null })?.country, null)
  })

  it('одна битая строка корзины не уносит остальные, избранное и валюту', () => {
    const s = parse({
      cart: [
        null,
        { id: 'arrow-look', variant: 'AL-MIX', qty: 2 },
        { id: 'lash-glue' },
        { id: 7, variant: 'X', qty: 1 },
        { id: 'lash-glue', variant: 'LG-5', qty: 0 },
        { id: 'lash-glue', variant: 'LG-5', qty: -3 },
        { id: 'lash-glue', variant: 'LG-5', qty: 1.5 },
        'arrow-look',
        { id: 'lash-glue', variant: 'LG-5', qty: 1 },
      ],
      favorites: ['arrow-look', null, 5, 'lash-glue', 'arrow-look'],
      currency: 'KZT',
      country: 'KZ',
      regionAsked: true,
    })
    assert.deepEqual(s?.cart, [
      { id: 'arrow-look', variant: 'AL-MIX', qty: 2 },
      { id: 'lash-glue', variant: 'LG-5', qty: 1 },
    ])
    assert.deepEqual(s?.favorites, ['arrow-look', 'lash-glue'])
    assert.equal(s?.currency, 'KZT')
    assert.equal(s?.country, 'KZ')
  })

  it('корзина не массивом — пустая корзина, остальное цело', () => {
    const s = parse({ cart: { a: 1 }, favorites: 'arrow-look', currency: 'EUR' })
    assert.deepEqual(s?.cart, [])
    assert.deepEqual(s?.favorites, [])
    assert.equal(s?.currency, 'EUR')
  })

  it('количество строкой (старый формат) читается числом; больше 99 — 99, как у «+»', () => {
    const s = parse({ cart: [{ id: 'a', variant: 'A1', qty: '3' }, { id: 'b', variant: 'B1', qty: 500 }] })
    assert.deepEqual(s?.cart, [
      { id: 'a', variant: 'A1', qty: 3 },
      { id: 'b', variant: 'B1', qty: 99 },
    ])
  })

  it('каталог прочитан: снятое выбрасывается, старый ключ (артикул) переводится на slug, двойники сливаются', () => {
    const s = parse(
      {
        cart: [
          { id: 'AL-MIX', variant: 'AL-MIX', qty: 1 },
          { id: 'arrow-look', variant: 'AL-MIX', qty: 2 },
          { id: 'gone-item', variant: 'G-1', qty: 1 },
          { id: 'lash-glue', variant: 'NO-SUCH-SKU', qty: 1 },
          { id: 'glass-old-id', variant: 'LG-5', qty: 1 },
        ],
        favorites: ['AL-MIX2', 'gone-item', 'lash-glue'],
      },
      [LASH, GLUE],
    )
    assert.deepEqual(s?.cart, [
      { id: 'arrow-look', variant: 'AL-MIX', qty: 3 },
      { id: 'lash-glue', variant: 'LG-5', qty: 1 },
    ])
    assert.deepEqual(s?.favorites, ['arrow-look', 'lash-glue'])
  })

  it('каталога нет (админка не ответила) — строки правильной формы хранятся как есть', () => {
    const s = parse({ cart: [{ id: 'gone-item', variant: 'G-1', qty: 1 }], favorites: ['gone-item'] })
    assert.deepEqual(s?.cart, [{ id: 'gone-item', variant: 'G-1', qty: 1 }])
    assert.deepEqual(s?.favorites, ['gone-item'])
  })

  it('промокод и переспрос региона: мусор — значения по умолчанию', () => {
    assert.equal(parse({ promo: 'QA150' })?.promo, 'QA150')
    assert.equal(parse({ promo: { code: 1 } })?.promo, null)
    assert.equal(parse({ regionAsked: false })?.regionAsked, false)
    assert.equal(parse({ regionAsked: 'нет' })?.regionAsked, true)
    assert.equal(parse({})?.regionAsked, true)
  })
})

describe('dropSent: после заказа уходит только отправленное (пачка 9а+)', () => {
  const cart = [
    { id: 'dune', variant: 'DUNE-1', qty: 1 },
    { id: 'dune', variant: 'DUNE-2', qty: 2 },
    { id: 'tulum', variant: 'TLM-11C', qty: 1 },
  ]
  it('несчитанная строка, которой в заказе не было, остаётся (раньше заказ уносил всю корзину)', () => {
    assert.deepEqual(dropSent(cart, [{ id: 'dune', variant: 'DUNE-1' }, { id: 'dune', variant: 'DUNE-2' }]), [
      { id: 'tulum', variant: 'TLM-11C', qty: 1 },
    ])
  })
  it('вариант — отдельная строка: другой вариант того же товара остаётся', () => {
    assert.deepEqual(
      dropSent(cart, [{ id: 'dune', variant: 'DUNE-1' }]).map((l) => l.variant),
      ['DUNE-2', 'TLM-11C'],
    )
  })
  it('ушло всё — корзина пуста', () => {
    assert.deepEqual(dropSent(cart, cart), [])
  })
})

describe('тексты недогруженной корзины (пачка 9а+)', () => {
  for (const lang of LOCALES) {
    it(`${lang}: почему заказ ждёт и чем обновить`, () => {
      assert.ok(CONTENT[lang].cart.partial.trim())
      assert.ok(CONTENT[lang].cart.refresh.trim())
    })
  }
})

describe('строки несчитанных товаров (пачка 9а++)', () => {
  const opts = { currencies: CURRENCIES, countries: ['RU'], promo: storedPromo }
  const LASH = { id: 'arrow-look', variants: [{ sku: 'AL-MIX' }] }
  const raw = JSON.stringify({
    cart: [
      { id: 'arrow-look', variant: 'AL-MIX', qty: 1, name: '  ARROW LOOK  ' },
      // Прежний формат: ключ — артикул из файла витрины, он же вариант.
      { id: '19000091588', variant: '19000091588', qty: 2 },
      { id: 'glass-old', variant: 'LG-1', qty: 1 },
      { id: 'gone-lash', variant: 'GL-1', qty: 1 },
    ],
    favorites: ['arrow-look', '19000091588', 'gone-lash'],
  })
  it('название строки хранится (обрезанным) — им зовут строку, чья карточка не загрузилась', () => {
    const s = parseStore(raw, { ...opts, known: null })
    assert.equal(s?.cart[0].name, 'ARROW LOOK')
    assert.equal(s?.cart[1].name, undefined)
  })
  it('пока есть несчитанные — строки прежнего формата хранятся: их нечем перевести на slug несчитанного', () => {
    const s = parseStore(raw, { ...opts, known: [LASH], keep: ['tulum'] })
    assert.deepEqual(
      s?.cart.map((l) => l.id),
      ['arrow-look', '19000091588', 'glass-old'],
    )
    assert.deepEqual(s?.favorites, ['arrow-look', '19000091588'])
  })
  it('каталог прочитан целиком — прежний формат переводится или выбрасывается, как раньше', () => {
    const s = parseStore(raw, { ...opts, known: [LASH], keep: [] })
    assert.deepEqual(s?.cart.map((l) => l.id), ['arrow-look'])
    assert.deepEqual(s?.favorites, ['arrow-look'])
  })
  it('9а+++: снятый товар без вариантов (артикул = slug) — не «прежний формат», уходит', () => {
    const one = JSON.stringify({ cart: [{ id: 'old-glue', variant: 'old-glue', qty: 1 }], favorites: [] })
    const s = parseStore(one, { ...opts, known: [LASH], keep: ['tulum'] })
    assert.deepEqual(s?.cart, [])
  })
  for (const lang of LOCALES) {
    it(`${lang}: заглушка, «оформить без них» и сумма без незагрузившихся`, () => {
      const t = CONTENT[lang]
      for (const text of [t.cart.unread, t.cart.partialTotal, t.checkout.partialSend, t.checkout.sendWithout, t.checkout.unreadRow]) {
        assert.ok(text.trim())
      }
    })
  }
})

describe('молодые строки и отметки не чистятся (пачка 9а5, С-1)', () => {
  const opts = { currencies: CURRENCIES, countries: ['RU'], promo: storedPromo }
  const LASH = { id: 'arrow-look', variants: [{ sku: 'AL-MIX' }] }
  const now = 1_000_000
  const young = { now, ms: 360_000 }
  const raw = JSON.stringify({
    cart: [
      // Новинку положили на /en минуту назад; список /ru её ещё не знает.
      { id: 'new-lash', variant: 'NL-1', qty: 1, at: now - 60_000 },
      // Снятый товар, положенный давно, — уходит, как раньше.
      { id: 'gone-lash', variant: 'GL-1', qty: 1, at: now - 3_600_000 },
      // Без времени (старые хранилища) — как раньше.
      { id: 'old-lash', variant: 'OL-1', qty: 1 },
    ],
    favorites: ['new-lash', 'gone-lash'],
    favoritesAt: { 'new-lash': now - 60_000, 'gone-lash': now - 3_600_000 },
  })
  it('строка и отметка моложе срока кэша списка (+ запас) хранятся, старше и без времени — сверяются', () => {
    const s = parseStore(raw, { ...opts, known: [LASH], keep: [], young })
    assert.deepEqual(s?.cart.map((l) => l.id), ['new-lash'])
    assert.equal(s?.cart[0].at, now - 60_000)
    assert.deepEqual(s?.favorites, ['new-lash'])
    assert.deepEqual(s?.favoritesAt, { 'new-lash': now - 60_000 })
  })
  it('9а6: время добавления из будущего — не «молодая»: чистится, как без времени', () => {
    const future = JSON.stringify({ cart: [{ id: 'gone-lash', variant: 'GL-1', qty: 1, at: now + 86_400_000 }] })
    const s = parseStore(future, { ...opts, known: [LASH], keep: [], young })
    assert.deepEqual(s?.cart, [])
  })
  it('без young — как раньше: чистится всё, чего нет в прочитанном', () => {
    const s = parseStore(raw, { ...opts, known: [LASH], keep: [] })
    assert.deepEqual(s?.cart, [])
    assert.deepEqual(s?.favorites, [])
  })
  it('мусор во времени не ломает разбор: строка — как без времени', () => {
    const bad = JSON.stringify({ cart: [{ id: 'arrow-look', variant: 'AL-MIX', qty: 1, at: 'вчера' }], favoritesAt: [1] })
    const s = parseStore(bad, { ...opts, known: [LASH], keep: [], young })
    assert.deepEqual(s?.cart, [{ id: 'arrow-look', variant: 'AL-MIX', qty: 1 }])
    assert.deepEqual(s?.favoritesAt, {})
  })
})
