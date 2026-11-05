/**
 * Полнота снимка каталога (аудит E-05, пачка 9а+): несчитанная карточка — не
 * снятый товар, повтор — только на быстрый сбой, срок страницы — по причине,
 * дыра считается поштучно.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  MissLog,
  NEGATIVE_MS,
  PERSIST_MS,
  cartGap,
  listPageTtl,
  longerTtl,
  missOf,
  pageTtl,
  purgeAgainst,
  retryNow,
  slugFate,
  snapshotState,
} from './catalog-snapshot.ts'
import { parseStore } from './store-sync.ts'
import { CURRENCIES, LOCALES } from './i18n.ts'
import { CONTENT } from './content.ts'

describe('missOf: прочитали ли и почему нет', () => {
  it('сбой связи и 5xx — upstream; не ответила за время ожидания — timeout', () => {
    assert.deepEqual(missOf({ ok: false, code: 'upstream' }), { kind: 'upstream' })
    assert.deepEqual(missOf({ ok: false, code: 'upstream', timedOut: true }), { kind: 'timeout' })
  })
  it('лимит ключа — rate со сроком; ключ, модуль, запрос — refused', () => {
    assert.deepEqual(missOf({ ok: false, code: 'rate', retryAfter: 42 }), { kind: 'rate', retryAfter: 42 })
    for (const code of ['not-configured', 'bad-request', 'invalid']) {
      assert.deepEqual(missOf({ ok: false, code }), { kind: 'refused' }, code)
    }
  })
  it('404 — товара в админке нет: это ответ, а не дыра', () => {
    assert.equal(missOf({ ok: false, code: 'not-found' }), null)
  })
  it('200 с телом — прочитали; 200 без тела или страница списка не массивом — сбой', () => {
    assert.equal(missOf({ ok: true, data: { slug: 'a', name: 'A' } }), null)
    assert.deepEqual(missOf({ ok: true, data: null }), { kind: 'upstream', badBody: true })
    assert.deepEqual(missOf({ ok: true, data: { items: [] } }, Array.isArray), { kind: 'upstream', badBody: true })
    assert.equal(missOf({ ok: true, data: [] }, Array.isArray), null)
  })
})

describe('retryNow: повтор сразу — только быстрый сбой, пока он не затянулся', () => {
  it('upstream — да; затянувшийся — нет', () => {
    assert.equal(retryNow({ kind: 'upstream' }, false), true)
    assert.equal(retryNow({ kind: 'upstream' }, true), false)
  })
  it('лимит, таймаут, отказ — нет: второй 429 гарантирован, висящая админка повиснет снова', () => {
    for (const kind of ['rate', 'timeout', 'refused'] as const) assert.equal(retryNow({ kind }, false), false, kind)
  })
  it('9а++: 200 не того тела — повтор коротким сроком: мусор из кэша надо выгнать', () => {
    assert.equal(retryNow({ kind: 'upstream', badBody: true }, false), true)
  })
  it('9а+++: у затянувшейся карточки — без повтора (он опустил бы срок всех страниц), у списка — всегда', () => {
    assert.equal(retryNow({ kind: 'upstream', badBody: true }, true), false)
    assert.equal(retryNow({ kind: 'upstream', badBody: true }, true, true), true)
  })
})

describe('MissLog: сбой одного адреса подряд', () => {
  const up = { kind: 'upstream' } as const
  it('затягивается через PERSIST_MS и сбрасывается чтением', () => {
    const log = new MissLog()
    assert.equal(log.persistent('a', 0), false)
    assert.equal(log.note('a', 0, up), false)
    assert.equal(log.note('a', PERSIST_MS - 1, up), false)
    assert.equal(log.persistent('a', PERSIST_MS), true)
    assert.equal(log.note('a', PERSIST_MS, up), true)
    log.clear('a')
    assert.equal(log.persistent('a', PERSIST_MS * 2), false)
  })
  it('9а+++: отрицательный кэш — упавший меньше 15 с назад адрес не перечитывается', () => {
    const log = new MissLog()
    assert.equal(log.recent('a', 0), null)
    log.note('a', 1000, { kind: 'timeout' })
    // Зависшая карточка: следующий заход — «не загрузилось» сразу, а не 12 с ожидания.
    assert.deepEqual(log.recent('a', 1000 + NEGATIVE_MS - 1), { kind: 'timeout', persistent: false })
    assert.equal(log.recent('a', 1000 + NEGATIVE_MS), null)
    // Окно — от последнего сбоя, затянулся ли — от первого.
    log.note('a', PERSIST_MS + 5000, { kind: 'upstream' })
    assert.deepEqual(log.recent('a', PERSIST_MS + 6000), { kind: 'upstream', persistent: true })
    log.clear('a')
    assert.equal(log.recent('a', PERSIST_MS + 6000), null)
  })
  it('9а+++: лимит ключа — не раньше Retry-After', () => {
    const log = new MissLog()
    log.note('a', 0, { kind: 'rate', retryAfter: 90 })
    assert.ok(log.recent('a', 60_000))
    assert.equal(log.recent('a', 90_000), null)
  })
})

describe('pageTtl: срок страницы с дырой в каталоге', () => {
  const limits = { short: 15, ttl: 300 }
  it('быстрый сбой — 15 с, висит — минута', () => {
    assert.equal(pageTtl([{ kind: 'upstream' }], limits), 15)
    assert.equal(pageTtl([{ kind: 'timeout' }], limits), 60)
  })
  it('лимит ключа — не короче минуты и Retry-After (раньше — 15 с ровно при пустом ведре)', () => {
    assert.equal(pageTtl([{ kind: 'rate' }], limits), 60)
    assert.equal(pageTtl([{ kind: 'rate', retryAfter: 90 }], limits), 90)
    assert.equal(pageTtl([{ kind: 'rate', retryAfter: 10_000 }], limits), 300)
    assert.equal(pageTtl([{ kind: 'upstream' }, { kind: 'rate', retryAfter: 20 }], limits), 60)
  })
  it('отказ ключа или запроса и затянувшийся сбой — срок не трогаем', () => {
    assert.equal(pageTtl([{ kind: 'refused' }], limits), null)
    assert.equal(pageTtl([{ kind: 'upstream', persistent: true }], limits), null)
    assert.equal(pageTtl([], limits), null)
  })
})

describe('listPageTtl: сбой списка — короткий срок и после 10 минут (9а++)', () => {
  const limits = { short: 15, ttl: 300 }
  it('свежий сбой — как у карточки', () => {
    assert.equal(listPageTtl({ kind: 'upstream' }, limits), 15)
    assert.equal(listPageTtl({ kind: 'rate', retryAfter: 90 }, limits), 90)
  })
  it('затянувшийся — не пять минут «каталог недоступен», а минута (раньше — обычный срок)', () => {
    assert.equal(listPageTtl({ kind: 'upstream', persistent: true }, limits), 60)
    assert.equal(listPageTtl({ kind: 'timeout', persistent: true }, limits), 60)
    assert.equal(listPageTtl({ kind: 'rate', retryAfter: 120, persistent: true }, limits), 120)
  })
  it('отказ ключа — по-прежнему обычный срок', () => {
    assert.equal(listPageTtl({ kind: 'refused', persistent: true }, limits), null)
  })
  it('longerTtl: из двух сроков — длиннее, без названных — null', () => {
    assert.equal(longerTtl(15, 60), 60)
    assert.equal(longerTtl(null, 60), 60)
    assert.equal(longerTtl(15, null), 15)
    assert.equal(longerTtl(null, null), null)
  })
})

describe('snapshotState: ok, unread и complete', () => {
  const base = { listOk: true, truncated: false, listed: 3, products: 3, unread: [] as string[] }
  it('всё прочитано — полный', () => {
    assert.deepEqual(snapshotState(base), { ok: true, unread: [], complete: true })
  })
  it('одна карточка не прочитана — её slug в unread, снимок неполный', () => {
    assert.deepEqual(snapshotState({ ...base, products: 2, unread: ['tulum'] }), {
      ok: true,
      unread: ['tulum'],
      complete: false,
    })
  })
  it('карточка 404 или без названия — товара нет, снимок полный', () => {
    assert.deepEqual(snapshotState({ ...base, products: 2 }), { ok: true, unread: [], complete: true })
  })
  it('список не дочитан или ответил не списком — судить не о чем: unread null', () => {
    assert.deepEqual(snapshotState({ ...base, listOk: false }), { ok: false, unread: null, complete: false })
  })
  it('ни одной карточки — не ok, но список прочитан: несчитанные известны поштучно', () => {
    assert.deepEqual(snapshotState({ ...base, products: 0, unread: ['a', 'b', 'c'] }), {
      ok: false,
      unread: ['a', 'b', 'c'],
      complete: false,
    })
  })
  it('пустой список — «товаров нет», но не полный: корзины по нему не чистятся (раньше чистились все)', () => {
    assert.deepEqual(snapshotState({ ...base, listed: 0, products: 0 }), { ok: true, unread: null, complete: false })
  })
  it('товаров больше потолка витрины — хвоста не видели, судить не о чем', () => {
    assert.deepEqual(snapshotState({ ...base, truncated: true }), { ok: true, unread: null, complete: false })
  })
})

describe('slugFate: что снимок знает о товаре', () => {
  const snap = { products: [{ slug: 'dune' }], unread: ['tulum'] }
  it('в каталоге — read; карточка не прочитана — unread; иначе — gone', () => {
    assert.equal(slugFate(snap, 'dune'), 'read')
    assert.equal(slugFate(snap, 'tulum'), 'unread')
    assert.equal(slugFate(snap, 'old'), 'gone')
  })
  it('список не прочитан — о любом товаре судить нельзя', () => {
    assert.equal(slugFate({ products: [], unread: null }, 'old'), 'unread')
  })
})

describe('purgeAgainst: корзина чистится по прочитанному, несчитанное хранится', () => {
  const products = [{ id: 'dune', variants: [{ sku: 'DUNE-1' }] }]
  const raw = JSON.stringify({
    cart: [
      { id: 'dune', variant: 'DUNE-1', qty: 1 },
      { id: 'tulum', variant: 'TLM-11C', qty: 2 },
      { id: 'old', variant: 'OLD-1', qty: 1 },
    ],
    favorites: ['dune', 'tulum', 'old'],
  })
  const read = (catalog: { products: typeof products; unread: string[] | null }) => {
    const purge = purgeAgainst(catalog)
    return parseStore(raw, {
      currencies: CURRENCIES,
      countries: ['RU'],
      known: purge?.products ?? null,
      keep: purge?.keep,
      promo: () => null,
    })
  }

  it('карточка tulum не прочитана — tulum хранится, снятый old уходит (раньше не уходил ни у кого)', () => {
    const s = read({ products, unread: ['tulum'] })
    assert.deepEqual(s?.cart.map((l) => l.id), ['dune', 'tulum'])
    assert.deepEqual(s?.favorites, ['dune', 'tulum'])
  })
  it('всё прочитано — уходит всё, чего нет', () => {
    const s = read({ products, unread: [] })
    assert.deepEqual(s?.cart.map((l) => l.id), ['dune'])
    assert.deepEqual(s?.favorites, ['dune'])
  })
  it('список не прочитан — сверять не с чем: всё цело', () => {
    const s = read({ products, unread: null })
    assert.equal(s?.cart.length, 3)
    assert.deepEqual(s?.favorites, ['dune', 'tulum', 'old'])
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

describe('карточка несчитанного товара при работающем каталоге (М-1, пачка 9а+++)', () => {
  for (const lang of LOCALES) {
    it(`${lang}: «этот товар не загрузился», а не «каталог недоступен»`, () => {
      const c = CONTENT[lang].catalog
      assert.ok(c.cardOffline.trim() && c.cardOfflineHint.trim())
      assert.notEqual(c.cardOffline, c.offline)
    })
  }
})
