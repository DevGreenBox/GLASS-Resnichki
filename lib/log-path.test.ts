import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loggedPath } from './log-path.ts'

test('loggedPath: ключ заказа из строки запроса в журнал не попадает', () => {
  assert.equal(loggedPath('/orders/GLS-2026-000007?token=tok-secret'), '/orders/GLS-2026-000007')
  assert.equal(loggedPath('/delivery/cdek/pvz?city_code=44'), '/delivery/cdek/pvz')
})

test('loggedPath: адрес без строки запроса не меняется', () => {
  assert.equal(loggedPath('/cart/quote'), '/cart/quote')
})
