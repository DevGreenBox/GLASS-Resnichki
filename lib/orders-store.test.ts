/**
 * Ключи к заказам в браузере: заказ открывается и тогда, когда хранилище
 * браузера запрещено (строгие настройки, встроенные браузеры) — аудит B-13.
 * Запуск: `pnpm test`.
 */

import { afterEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { orderToken, saveOrder } from './orders-store.ts'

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

  it('пустой номер или ключ не сохраняются', () => {
    denyStorage()
    saveOrder('', 'tok')
    saveOrder('GLS-2026-000103', '')
    assert.equal(orderToken(''), null)
    assert.equal(orderToken('GLS-2026-000103'), null)
  })
})
