/**
 * Кэш справочников СДЭК в памяти витрины (аудит D-04): срок, предел размера,
 * и главное — отказ админки в кэш не попадает.
 * Запуск: `pnpm test` (встроенный `node --test`, Node исполняет .ts сам).
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { CITY_HINTS_MAX, CITY_HINTS_TTL_MS, PVZ_MAX, PVZ_TTL_MS, TtlCache, filledOk, hintsKey } from './ttl-cache.ts'

function clock(start = 1_000_000) {
  let t = start
  return { now: () => t, go: (ms: number) => (t += ms) }
}

type Res = { ok: true; data: string[] } | { ok: false; status: number }

/** Загрузчик, который считает обращения «к админке». */
function upstream(answers: Res[]) {
  let calls = 0
  return {
    get calls() {
      return calls
    },
    fetch: async (): Promise<Res> => answers[Math.min(calls++, answers.length - 1)],
  }
}

describe('TtlCache: срок', () => {
  it('в срок — из кэша, после — заново', async () => {
    const c = clock()
    const cache = new TtlCache<Res>(60_000, 10, c.now)
    const up = upstream([{ ok: true, data: ['Москва'] }])
    await cache.load('k', up.fetch, filledOk)
    c.go(59_999)
    assert.deepEqual(await cache.load('k', up.fetch, filledOk), { ok: true, data: ['Москва'] })
    assert.equal(up.calls, 1)
    c.go(1)
    await cache.load('k', up.fetch, filledOk)
    assert.equal(up.calls, 2)
  })

  it('сроки по делу: подсказки — минуты, пункты выдачи — 10–30 минут', () => {
    assert.ok(CITY_HINTS_TTL_MS >= 60_000 && CITY_HINTS_TTL_MS <= 15 * 60_000)
    assert.ok(PVZ_TTL_MS >= 10 * 60_000 && PVZ_TTL_MS <= 30 * 60_000)
  })
})

describe('TtlCache: ошибки не кэшируются', () => {
  it('отказ админки (502, 429) — следующий запрос снова идёт в админку', async () => {
    const cache = new TtlCache<Res>(60_000, 10)
    const up = upstream([
      { ok: false, status: 502 },
      { ok: false, status: 429 },
      { ok: true, data: ['Москва'] },
    ])
    assert.deepEqual(await cache.load('k', up.fetch, filledOk), { ok: false, status: 502 })
    assert.deepEqual(await cache.load('k', up.fetch, filledOk), { ok: false, status: 429 })
    assert.deepEqual(await cache.load('k', up.fetch, filledOk), { ok: true, data: ['Москва'] })
    assert.deepEqual(await cache.load('k', up.fetch, filledOk), { ok: true, data: ['Москва'] })
    assert.equal(up.calls, 3)
    assert.equal(cache.size, 1)
  })

  it('пустой список не закрепляется: «пунктов нет» из-за сбоя СДЭК не держится 20 минут', async () => {
    const cache = new TtlCache<Res>(60_000, 10)
    const up = upstream([
      { ok: true, data: [] },
      { ok: true, data: ['P44-1'] },
    ])
    assert.deepEqual(await cache.load('44', up.fetch, filledOk), { ok: true, data: [] })
    assert.deepEqual(await cache.load('44', up.fetch, filledOk), { ok: true, data: ['P44-1'] })
    assert.equal(up.calls, 2)
  })

  it('filledOk: только удачный непустой ответ', () => {
    assert.equal(filledOk({ ok: true, data: ['a'] }), true)
    assert.equal(filledOk({ ok: true, data: [] }), false)
    assert.equal(filledOk({ ok: false }), false)
    assert.equal(filledOk({ ok: true, data: null }), false)
  })
})

describe('TtlCache: размер', () => {
  it('не растёт выше предела, вытесняются самые старые', () => {
    const c = clock()
    const cache = new TtlCache<number>(60_000, 10, c.now)
    for (let i = 0; i < 100; i++) {
      cache.set(`q${i}`, i)
      c.go(10)
    }
    assert.ok(cache.size <= 10)
    assert.equal(cache.get('q0'), undefined)
    assert.equal(cache.get('q99'), 99)
  })

  it('пределы у боевых кэшей есть', () => {
    assert.ok(CITY_HINTS_MAX > 0 && CITY_HINTS_MAX <= 5000)
    assert.ok(PVZ_MAX > 0 && PVZ_MAX <= 500)
  })
})

describe('hintsKey: ключ подсказок', () => {
  it('страна и запрос; разные страны — разные записи', () => {
    assert.equal(hintsKey('RU', 'Мос'), 'RU|Мос')
    assert.notEqual(hintsKey('RU', 'Минск'), hintsKey('BY', 'Минск'))
    assert.equal(hintsKey('', 'Мос'), '|Мос')
  })
})
