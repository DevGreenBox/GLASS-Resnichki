/**
 * Заказ для страницы статуса (`/orders/<номер>`): без ключа запрос не уходит —
 * админка без ключа всегда отвечает «не найдено», а 404 падал в консоль
 * покупательницы (замечание тестировщика 15.11). Запуск: `pnpm test`.
 */

import { afterEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { loadOrder } from './order-load.ts'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

function stub(status: number, body: unknown) {
  const calls: { url: string; headers?: HeadersInit }[] = []
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), headers: init?.headers })
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch
  return calls
}

describe('loadOrder', () => {
  it('без ключа — «не найдено» сразу, без запроса', async () => {
    const calls = stub(200, { data: {} })
    assert.deepEqual(await loadOrder('GL-1', null, new AbortController().signal), { ok: false, code: 'not-found' })
    assert.equal(calls.length, 0)
  })
  it('с ключом — запрос с заголовком ключа, ответ — заказ', async () => {
    const calls = stub(200, { data: { number: 'GL-1' } })
    const got = await loadOrder('GL-1', 'tok', new AbortController().signal)
    assert.deepEqual(got, { ok: true, order: { number: 'GL-1' } })
    assert.equal(calls[0].url, '/api/orders/GL-1')
    assert.deepEqual(calls[0].headers, { 'x-order-token': 'tok' })
  })
  it('с ключом, а заказа нет — код ручки; лимит — с ожиданием', async () => {
    stub(404, { error: 'not-found' })
    assert.deepEqual(await loadOrder('GL-1', 'tok', new AbortController().signal), { ok: false, code: 'not-found' })
    stub(429, { error: 'rate', retryAfter: 7 })
    const r = await loadOrder('GL-1', 'tok', new AbortController().signal)
    assert.equal(r.ok, false)
    assert.equal(!r.ok && r.code, 'rate')
  })
})
