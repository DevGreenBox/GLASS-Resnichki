/**
 * Защита POST-ручек витрины от чужих сайтов и больших тел (ревью сдачи,
 * Б-3 и Б-5): заявка «через менеджера» принимает только JSON со своего
 * сайта и не больше 32 КБ. Запуск: `pnpm test`.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { POST_MAX_BYTES, postRefusal, readJsonCapped } from './post-guard.ts'

const h = (o: Record<string, string>) => new Headers(o)
const JSON_CT = { 'content-type': 'application/json', host: 'glassowm.com' }

describe('postRefusal — до чтения тела', () => {
  it('JSON со своего сайта — проходит (браузер шлёт Sec-Fetch-Site: same-origin и свой Origin)', () => {
    assert.equal(postRefusal(h({ ...JSON_CT, 'sec-fetch-site': 'same-origin', origin: 'https://glassowm.com' })), null)
    assert.equal(postRefusal(h({ 'content-type': 'application/json; charset=utf-8', host: 'glassowm.com' })), null)
  })
  it('не JSON — 415: text/plain с чужой страницы уходит без preflight, а JSON — нет', () => {
    assert.deepEqual(postRefusal(h({ ...JSON_CT, 'content-type': 'text/plain' })), { status: 415 })
    assert.deepEqual(postRefusal(h({ host: 'glassowm.com' })), { status: 415 })
    assert.deepEqual(postRefusal(h({ ...JSON_CT, 'content-type': 'application/x-www-form-urlencoded' })), { status: 415 })
  })
  it('чужой сайт — 403: Sec-Fetch-Site: cross-site или Origin не наш', () => {
    assert.deepEqual(postRefusal(h({ ...JSON_CT, 'sec-fetch-site': 'cross-site' })), { status: 403 })
    assert.deepEqual(postRefusal(h({ ...JSON_CT, origin: 'https://evil.example' })), { status: 403 })
    assert.deepEqual(postRefusal(h({ ...JSON_CT, origin: 'null' })), { status: 403 })
  })
  it('Origin сверяется с Host, X-Forwarded-Host или адресом сайта', () => {
    assert.equal(postRefusal(h({ ...JSON_CT, host: '127.0.0.1:3000', 'x-forwarded-host': 'glassowm.com', origin: 'https://glassowm.com' })), null)
    assert.equal(postRefusal(h({ ...JSON_CT, host: '127.0.0.1:3000', origin: 'https://glassowm.com' }), 'https://glassowm.com'), null)
    // Поддомен магазина — тот же сайт (same-site), браузер это и говорит.
    assert.equal(postRefusal(h({ ...JSON_CT, 'sec-fetch-site': 'same-site', origin: 'https://admin.glassowm.com' })), null)
  })
  it('объявленное тело больше 32 КБ — 413, не читая', () => {
    assert.equal(POST_MAX_BYTES, 32 * 1024)
    assert.deepEqual(postRefusal(h({ ...JSON_CT, 'content-length': String(POST_MAX_BYTES + 1) })), { status: 413 })
    assert.equal(postRefusal(h({ ...JSON_CT, 'content-length': String(POST_MAX_BYTES) })), null)
  })
})

describe('readJsonCapped — тело читается не дальше предела', () => {
  const req = (body: string) => new Request('http://x/api', { method: 'POST', body })
  it('объект — ok', async () => {
    assert.deepEqual(await readJsonCapped(req('{"a":1}')), { ok: true, value: { a: 1 } })
  })
  it('больше предела без Content-Length (поток) — 413', async () => {
    const big = JSON.stringify({ comment: 'x'.repeat(POST_MAX_BYTES) })
    assert.deepEqual(await readJsonCapped(req(big)), { ok: false, status: 413 })
  })
  it('не JSON и не объект — 400', async () => {
    assert.deepEqual(await readJsonCapped(req('nope')), { ok: false, status: 400 })
    assert.deepEqual(await readJsonCapped(req('[1,2]')), { ok: false, status: 400 })
    assert.deepEqual(await readJsonCapped(req('')), { ok: false, status: 400 })
  })
})
