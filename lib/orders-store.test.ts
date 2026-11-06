/**
 * Ключи к заказам в браузере: заказ открывается и тогда, когда хранилище
 * браузера запрещено (строгие настройки, встроенные браузеры) — аудит B-13.
 * Запуск: `pnpm test`.
 */

import { afterEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  RECENT_MS,
  browserOrders,
  orderCountry,
  orderLang,
  orderOption,
  orderToken,
  pickOrders,
  pickRecent,
  recentOrders,
  saveOrder,
  type SavedOrder,
} from './orders-store.ts'

/** Хранилище, к которому браузер не пускает: любое обращение бросает, как SecurityError. */
function denyStorage() {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('SecurityError: доступ к хранилищу запрещён')
    },
  })
}

/** Рабочее хранилище в памяти — как localStorage. */
function fakeStorage(): Map<string, string> {
  const data = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    },
  })
  return data
}

afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage
})

describe('orders-store', () => {
  it('хранилище запрещено — ключ из ссылки письма всё равно находится до конца жизни вкладки', () => {
    denyStorage()
    saveOrder('GLS-2026-000101', 'tok-101')
    assert.equal(orderToken('GLS-2026-000101'), 'tok-101')
    assert.equal(orderToken('GLS-2026-000999'), null)
  })

  it('хранилище работает — ключ лежит в нём и переживает перезагрузку', () => {
    const data = fakeStorage()
    saveOrder('GLS-2026-000102', 'tok-102')
    assert.match(data.get('glass.orders.v1') ?? '', /tok-102/)
    assert.equal(orderToken('GLS-2026-000102'), 'tok-102')
  })

  it('страна оформления хранится рядом с ключом — для оплаты со страницы заказа', () => {
    const data = fakeStorage()
    saveOrder('GLS-2026-000104', 'tok-104', 'BY')
    assert.equal(orderCountry('GLS-2026-000104'), 'BY')
    assert.match(data.get('glass.orders.v1') ?? '', /"country":"BY"/)
    assert.equal(orderCountry('GLS-2026-000998'), null)
  })

  it('ссылка из письма приходит без страны — сохранённая страна заказа не теряется', () => {
    fakeStorage()
    saveOrder('GLS-2026-000105', 'tok-105', 'RU')
    saveOrder('GLS-2026-000105', 'tok-105')
    assert.equal(orderCountry('GLS-2026-000105'), 'RU')
    assert.equal(orderToken('GLS-2026-000105'), 'tok-105')
  })

  it('хранилище запрещено — страну до конца жизни вкладки держит память', () => {
    denyStorage()
    saveOrder('GLS-2026-000106', 'tok-106', 'KZ')
    saveOrder('GLS-2026-000106', 'tok-106')
    assert.equal(orderCountry('GLS-2026-000106'), 'KZ')
  })

  it('заказ без страны (оформлен до неё) — страны нет', () => {
    fakeStorage()
    saveOrder('GLS-2026-000107', 'tok-107')
    assert.equal(orderCountry('GLS-2026-000107'), null)
  })

  it('язык оформления хранится рядом с ключом — ссылка из письма ведёт на него', () => {
    const data = fakeStorage()
    saveOrder('GLS-2026-000108', 'tok-108', 'AE', 'ar')
    assert.equal(orderLang('GLS-2026-000108'), 'ar')
    assert.match(data.get('glass.orders.v1') ?? '', /"lang":"ar"/)
    assert.equal(orderLang('GLS-2026-000997'), null)
  })

  it('ссылка из письма приходит без языка — сохранённый язык заказа не теряется', () => {
    fakeStorage()
    saveOrder('GLS-2026-000109', 'tok-109', 'KZ', 'en')
    saveOrder('GLS-2026-000109', 'tok-109')
    assert.equal(orderLang('GLS-2026-000109'), 'en')
    assert.equal(orderCountry('GLS-2026-000109'), 'KZ')
  })

  it('хранилище запрещено — язык до конца жизни вкладки держит память', () => {
    denyStorage()
    saveOrder('GLS-2026-000110', 'tok-110', 'RU', 'en')
    saveOrder('GLS-2026-000110', 'tok-110')
    assert.equal(orderLang('GLS-2026-000110'), 'en')
  })

  it('заказ без языка (оформлен до него) или с чужим языком в хранилище — языка нет', () => {
    const data = fakeStorage()
    saveOrder('GLS-2026-000111', 'tok-111', 'RU')
    assert.equal(orderLang('GLS-2026-000111'), null)
    data.set('glass.orders.v1', JSON.stringify([{ number: 'GLS-2026-000112', token: 'tok-112', at: 1, lang: 'de' }]))
    assert.equal(orderLang('GLS-2026-000112'), null)
  })

  it('вариант оплаты с оформления хранится рядом с ключом; ссылка из письма его не стирает (пачка 11)', () => {
    fakeStorage()
    saveOrder('GLS-2026-000113', 'tok-113', 'KZ', 'ru', 'card_usd')
    saveOrder('GLS-2026-000113', 'tok-113')
    assert.equal(orderOption('GLS-2026-000113'), 'card_usd')
  })

  it('хранилище запрещено — вариант держит память; не по форме — варианта нет', () => {
    denyStorage()
    saveOrder('GLS-2026-000114', 'tok-114', 'RU', 'en', 'card_eur')
    assert.equal(orderOption('GLS-2026-000114'), 'card_eur')
    saveOrder('GLS-2026-000115', 'tok-115', 'RU', 'en', 'USD')
    assert.equal(orderOption('GLS-2026-000115'), null)
    assert.equal(orderOption('GLS-2026-000116'), null)
  })

  it('пустой номер или ключ не сохраняются', () => {
    denyStorage()
    saveOrder('', 'tok')
    saveOrder('GLS-2026-000103', '')
    assert.equal(orderToken(''), null)
    assert.equal(orderToken('GLS-2026-000103'), null)
  })
})

/**
 * Блок «Ваш заказ оформлен» на пустой корзине и оформлении (аудит B-07):
 * «Назад» из банка перезагружает оформление, корзина к этому времени уже
 * пуста, и без блока путь к только что созданному заказу терялся.
 */
describe('pickRecent: какие заказы назвать в блоке «Ваш заказ оформлен»', () => {
  const now = Date.UTC(2026, 10, 4, 12, 0, 0)
  const order = (number: string, agoMs: number): SavedOrder => ({ number, token: `tok-${number}`, at: now - agoMs })

  it('заказ этого браузера за последние сутки — в блоке; старше суток — нет', () => {
    const list = [order('GLS-A', 60_000), order('GLS-B', RECENT_MS + 60_000)]
    assert.deepEqual(
      pickRecent(list, now).map((o) => o.number),
      ['GLS-A'],
    )
  })

  it('несколько — сначала последний, и не больше трёх', () => {
    const list = [
      order('GLS-1', 5 * 3_600_000),
      order('GLS-2', 60_000),
      order('GLS-3', 3_600_000),
      order('GLS-4', 2 * 3_600_000),
    ]
    assert.deepEqual(
      pickRecent(list, now).map((o) => o.number),
      ['GLS-2', 'GLS-3', 'GLS-4'],
    )
  })

  it('нет заказов или время не число (испорченное хранилище) — блока нет', () => {
    assert.deepEqual(pickRecent([], now), [])
    const broken = { number: 'GLS-X', token: 't', at: 'вчера' } as unknown as SavedOrder
    assert.deepEqual(pickRecent([broken], now), [])
  })
})

describe('recentOrders: свежие заказы из хранилища браузера', () => {
  it('читает хранилище: свежий — да, суточной давности — нет', () => {
    const data = fakeStorage()
    // «Сейчас» — на неделю вперёд: заказы из памяти вкладки, оставленные
    // тестами выше, для него старше суток и в выборку не попадают.
    const now = Date.now() + 7 * RECENT_MS
    data.set(
      'glass.orders.v1',
      JSON.stringify([
        { number: 'GLS-2026-000201', token: 'tok-201', at: now - 10 * 60_000, country: 'RU' },
        { number: 'GLS-2026-000202', token: 'tok-202', at: now - 2 * RECENT_MS },
      ]),
    )
    assert.deepEqual(
      recentOrders(now).map((o) => o.number),
      ['GLS-2026-000201'],
    )
  })

  it('повторное сохранение ключа (ссылка из письма) не делает старый заказ свежим', () => {
    const data = fakeStorage()
    const old = Date.now() - 3 * RECENT_MS
    data.set('glass.orders.v1', JSON.stringify([{ number: 'GLS-2026-000203', token: 'tok-203', at: old }]))
    saveOrder('GLS-2026-000203', 'tok-203')
    const saved = JSON.parse(data.get('glass.orders.v1') ?? '[]') as SavedOrder[]
    assert.equal(saved[0].number, 'GLS-2026-000203')
    assert.equal(saved[0].at, old)
    assert.ok(!recentOrders().some((o) => o.number === 'GLS-2026-000203'))
  })

  it('новый заказ — свежий сразу после оформления', () => {
    fakeStorage()
    saveOrder('GLS-2026-000204', 'tok-204', 'KZ')
    assert.equal(recentOrders()[0]?.number, 'GLS-2026-000204')
  })

  it('хранилище запрещено — свежий заказ всё равно находится, пока жива вкладка', () => {
    denyStorage()
    saveOrder('GLS-2026-000205', 'tok-205', 'RU')
    assert.ok(recentOrders().some((o) => o.number === 'GLS-2026-000205'))
  })
})

describe('pickOrders: «Мои заказы» — все заказы этого браузера (E-04)', () => {
  const at = (h: number) => Date.UTC(2026, 10, 4) - h * 3_600_000
  const o = (number: string, hoursAgo: number): SavedOrder => ({ number, token: `tok-${number}`, at: at(hoursAgo) })

  it('сначала последний; старые заказы не отсекаются сутками, как в блоке «Ваш заказ оформлен»', () => {
    const list = [o('A', 72), o('B', 1), o('C', 24 * 30)]
    assert.deepEqual(
      pickOrders(list).map((x) => x.number),
      ['B', 'A', 'C'],
    )
  })

  it('не больше десяти — столько и хранит браузер', () => {
    const many = Array.from({ length: 14 }, (_, i) => o(`N${i}`, i))
    assert.equal(pickOrders(many).length, 10)
    assert.equal(pickOrders(many)[0].number, 'N0')
  })

  it('один номер дважды (хранилище и память вкладки) — одна строка; время не число — в конце', () => {
    const broken = { number: 'X', token: 'tok-x', at: Number.NaN }
    assert.deepEqual(
      pickOrders([o('A', 2), broken, o('A', 2), o('B', 5)]).map((x) => x.number),
      ['A', 'B', 'X'],
    )
  })
})

describe('browserOrders: заказы из хранилища и памяти вкладки', () => {
  it('читает хранилище целиком, а не только за сутки; заказ только в памяти — тоже в списке', () => {
    const data = fakeStorage()
    // «Сейчас» — на месяц вперёд: заказы из памяти вкладки, оставленные тестами
    // выше, старше и в первые десять не попадают.
    const now = Date.now() + 30 * RECENT_MS
    data.set(
      'glass.orders.v1',
      JSON.stringify([
        { number: 'GLS-2026-000301', token: 'tok-301', at: now - 5 * RECENT_MS },
        { number: 'GLS-2026-000302', token: 'tok-302', at: now - 60_000 },
        null,
        { number: '', token: 'tok-pusto', at: now },
      ]),
    )
    const mine = browserOrders()
      .map((x) => x.number)
      .filter((n) => n.startsWith('GLS-2026-0003'))
    assert.deepEqual(mine, ['GLS-2026-000302', 'GLS-2026-000301'])
  })

  it('хранилище запрещено — заказ этой вкладки всё равно в списке', () => {
    denyStorage()
    saveOrder('GLS-2026-000303', 'tok-303', 'RU', 'en')
    assert.ok(browserOrders().some((x) => x.number === 'GLS-2026-000303'))
  })
})
