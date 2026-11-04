/**
 * Ключи к заказам в браузере: заказ открывается и тогда, когда хранилище
 * браузера запрещено (строгие настройки, встроенные браузеры) — аудит B-13.
 * Запуск: `pnpm test`.
 */

import { afterEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { orderCountry, orderToken, saveOrder } from './orders-store.ts'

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

  it('пустой номер или ключ не сохраняются', () => {
    denyStorage()
    saveOrder('', 'tok')
    saveOrder('GLS-2026-000103', '')
    assert.equal(orderToken(''), null)
    assert.equal(orderToken('GLS-2026-000103'), null)
  })
})
