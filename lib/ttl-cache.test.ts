/**
 * Кэш справочников СДЭК в памяти витрины (аудит D-04): срок, предел размера,
 * и главное — отказ админки в кэш не попадает.
 * Запуск: `pnpm test` (встроенный `node --test`, Node исполняет .ts сам).
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  CITY_HINTS_EMPTY_TTL_MS,
  CITY_HINTS_MAX,
  CITY_HINTS_TTL_MS,
  PVZ_MAX,
  PVZ_TTL_MS,
  RefreshCache,
  TtlCache,
  filledOk,
  hintsKeep,
  hintsKey,
  hintsQuery,
} from './ttl-cache.ts'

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
    assert.equal(hintsKey('RU', 'Мос'), 'RU|мос')
    assert.notEqual(hintsKey('RU', 'Минск'), hintsKey('BY', 'Минск'))
    assert.equal(hintsKey('', 'Мос'), '|мос')
  })
})

/* ─── Доводка после нагрузочного замера (3-load.md: L4b, L-03, L-04) ─────── */

describe('hintsKey: регистр и пробелы не делят кэш', () => {
  it('«москва», «МОСКВА» и « Москва » — одна запись', () => {
    assert.equal(hintsKey('RU', 'москва'), hintsKey('RU', 'МОСКВА'))
    assert.equal(hintsKey('RU', ' Москва  '), hintsKey('RU', 'москва'))
    assert.equal(hintsKey('RU', 'Нижний   Новгород'), hintsKey('RU', 'нижний новгород'))
    assert.equal(hintsKey('RU', 'Нижний\tНовгород'), hintsKey('RU', 'Нижний Новгород'))
  })

  it('страна по-прежнему разделяет', () => {
    assert.notEqual(hintsKey('RU', 'минск'), hintsKey('BY', 'Минск'))
  })

  it('hintsQuery: в админку — запрос без лишних пробелов, регистр как набран', () => {
    assert.equal(hintsQuery('  Нижний   Новгород '), 'Нижний Новгород')
    assert.equal(hintsQuery('Мос'), 'Мос')
  })
})

describe('Подсказки: пустой ответ — коротко, ошибка — никогда', () => {
  type Hints = { ok: true; data: string[] } | { ok: false; status: number }

  it('hintsKeep: непустой — на срок кэша, пустой — на минуту, отказ — нет', () => {
    assert.equal(CITY_HINTS_EMPTY_TTL_MS, 60_000)
    assert.equal(hintsKeep({ ok: true, data: ['Москва'] }), true)
    assert.equal(hintsKeep({ ok: true, data: [] }), CITY_HINTS_EMPTY_TTL_MS)
    assert.equal(hintsKeep({ ok: false }), false)
    assert.equal(hintsKeep({ ok: true, data: null }), false)
  })

  it('пустой ответ держится 60 с, а не 10 минут; непустой — 10 минут', async () => {
    const c = clock()
    const cache = new TtlCache<Hints>(CITY_HINTS_TTL_MS, 10, c.now)
    const empty = upstream([{ ok: true, data: [] }])
    const full = upstream([{ ok: true, data: ['Москва'] }])
    await cache.load('RU|ыъ', empty.fetch, hintsKeep)
    await cache.load('RU|мос', full.fetch, hintsKeep)
    c.go(59_999)
    await cache.load('RU|ыъ', empty.fetch, hintsKeep)
    assert.equal(empty.calls, 1, 'в пределах минуты — из кэша')
    c.go(1)
    await cache.load('RU|ыъ', empty.fetch, hintsKeep)
    assert.equal(empty.calls, 2, 'через минуту — заново')
    c.go(CITY_HINTS_TTL_MS - 60_001)
    await cache.load('RU|мос', full.fetch, hintsKeep)
    assert.equal(full.calls, 1, 'непустой — весь срок кэша')
  })

  it('отказ (502, 429) в кэш не попадает, даже с hintsKeep', async () => {
    const cache = new TtlCache<Hints>(CITY_HINTS_TTL_MS, 10)
    const up = upstream([{ ok: false, status: 429 }, { ok: true, data: [] }])
    assert.deepEqual(await cache.load('k', up.fetch, hintsKeep), { ok: false, status: 429 })
    assert.deepEqual(await cache.load('k', up.fetch, hintsKeep), { ok: true, data: [] })
    assert.deepEqual(await cache.load('k', up.fetch, hintsKeep), { ok: true, data: [] })
    assert.equal(up.calls, 2)
  })

  it('пункты выдачи — как раньше: пустой список не кэшируется', async () => {
    const cache = new TtlCache<Res>(PVZ_TTL_MS, 10)
    const up = upstream([{ ok: true, data: [] }, { ok: true, data: [] }])
    await cache.load('44', up.fetch, filledOk)
    await cache.load('44', up.fetch, filledOk)
    assert.equal(up.calls, 2)
  })
})

/** Загрузчик, который отвечает, когда тест скажет. */
function gate<V>() {
  let calls = 0
  const waiting: Array<(v: V) => void> = []
  return {
    get calls() {
      return calls
    },
    fetch: (): Promise<V> => {
      calls++
      return new Promise<V>((resolve) => waiting.push(resolve))
    },
    answer(v: V) {
      for (const r of waiting.splice(0)) r(v)
    },
  }
}

describe('TtlCache.load: одновременные промахи — один запрос (L-04)', () => {
  it('50 одновременных промахов по ключу ждут один запрос и получают один ответ', async () => {
    const cache = new TtlCache<Res>(60_000, 10)
    const up = gate<Res>()
    const all = Promise.all(Array.from({ length: 50 }, () => cache.load('AM|ерев', up.fetch, filledOk)))
    await Promise.resolve()
    assert.equal(up.calls, 1)
    up.answer({ ok: true, data: ['Ереван'] })
    const got = await all
    assert.equal(got.length, 50)
    for (const r of got) assert.deepEqual(r, { ok: true, data: ['Ереван'] })
    assert.equal(up.calls, 1)
    // И дальше — из кэша.
    await cache.load('AM|ерев', up.fetch, filledOk)
    assert.equal(up.calls, 1)
  })

  it('разные ключи — разные запросы', async () => {
    const cache = new TtlCache<Res>(60_000, 10)
    const up = gate<Res>()
    const a = cache.load('a', up.fetch, filledOk)
    const b = cache.load('b', up.fetch, filledOk)
    await Promise.resolve()
    assert.equal(up.calls, 2)
    up.answer({ ok: true, data: ['x'] })
    await Promise.all([a, b])
  })

  it('отказ делят все, кто ждал, но в кэш он не попадает: следующий — новый запрос', async () => {
    const cache = new TtlCache<Res>(60_000, 10)
    const up = gate<Res>()
    const all = Promise.all(Array.from({ length: 5 }, () => cache.load('k', up.fetch, filledOk)))
    up.answer({ ok: false, status: 502 })
    for (const r of await all) assert.deepEqual(r, { ok: false, status: 502 })
    assert.equal(up.calls, 1)
    const again = cache.load('k', up.fetch, filledOk)
    up.answer({ ok: true, data: ['Москва'] })
    assert.deepEqual(await again, { ok: true, data: ['Москва'] })
    assert.equal(up.calls, 2)
  })

  it('загрузчик бросил (и сразу, и потом) — ожидание снимается, ключ не залипает', async () => {
    const cache = new TtlCache<Res>(60_000, 10)
    await assert.rejects(
      cache.load('k', () => {
        throw new Error('сразу')
      }, filledOk),
      /сразу/,
    )
    await assert.rejects(cache.load('k', () => Promise.reject(new Error('потом')), filledOk), /потом/)
    const up = upstream([{ ok: true, data: ['Москва'] }])
    assert.deepEqual(await cache.load('k', up.fetch, filledOk), { ok: true, data: ['Москва'] })
    assert.equal(up.calls, 1)
  })
})

describe('RefreshCache: своя память со сроком, одно обновление и прежнее при сбое (L-03)', () => {
  type P = { providers: string[] }
  const TBANK: P = { providers: ['tbank'] }
  const BOTH: P = { providers: ['tbank', 'prodamus'] }

  function setup(retryMs = 15_000) {
    const c = clock()
    const warned: Array<{ key: string; ageMs: number }> = []
    const cache = new RefreshCache<P>(60_000, retryMs, c.now, (key, ageMs) => warned.push({ key, ageMs }))
    return { c, cache, warned }
  }

  it('в срок — из памяти, без запроса', async () => {
    const { c, cache } = setup()
    const up = gate<P | undefined>()
    const first = cache.load('RU', up.fetch)
    up.answer(TBANK)
    assert.deepEqual(await first, TBANK)
    c.go(59_999)
    assert.deepEqual(await cache.load('RU', up.fetch), TBANK)
    assert.equal(up.calls, 1)
  })

  it('50 просмотров сразу после срока — одно обновление на страну (а не 50)', async () => {
    const { c, cache } = setup()
    const ru = gate<P | undefined>()
    const am = gate<P | undefined>()
    const warm = Promise.all([cache.load('RU', ru.fetch), cache.load('AM', am.fetch)])
    ru.answer(TBANK)
    am.answer(TBANK)
    await warm
    c.go(60_000)
    const views = Promise.all(
      Array.from({ length: 50 }, () => Promise.all([cache.load('RU', ru.fetch), cache.load('AM', am.fetch)])),
    )
    await Promise.resolve()
    assert.equal(ru.calls, 2)
    assert.equal(am.calls, 2)
    ru.answer(BOTH)
    am.answer(TBANK)
    for (const [r, a] of await views) {
      assert.deepEqual(r, BOTH)
      assert.deepEqual(a, TBANK)
    }
    assert.equal(ru.calls, 2)
  })

  it('сбой обновления — прежнее значение и предупреждение в журнал; повтор — не раньше retryMs', async () => {
    const { c, cache, warned } = setup(15_000)
    const up = gate<P | undefined>()
    const warm = cache.load('RU', up.fetch)
    up.answer(TBANK)
    await warm
    c.go(70_000)
    const views = Promise.all(Array.from({ length: 10 }, () => cache.load('RU', up.fetch)))
    up.answer(undefined)
    for (const v of await views) assert.deepEqual(v, TBANK)
    assert.equal(up.calls, 2)
    assert.deepEqual(warned, [{ key: 'RU', ageMs: 70_000 }])
    // Пока не вышел срок повтора — прежнее без запроса.
    c.go(14_999)
    assert.deepEqual(await cache.load('RU', up.fetch), TBANK)
    assert.equal(up.calls, 2)
    // Срок повтора вышел, админка ожила — новое значение.
    c.go(1)
    const next = cache.load('RU', up.fetch)
    up.answer(BOTH)
    assert.deepEqual(await next, BOTH)
    assert.equal(up.calls, 3)
    assert.equal(warned.length, 1)
  })

  it('загрузчик бросил — тоже прежнее значение', async () => {
    const { c, cache, warned } = setup()
    await cache.load('RU', async () => TBANK)
    c.go(60_000)
    assert.deepEqual(await cache.load('RU', () => Promise.reject(new Error('сеть'))), TBANK)
    assert.equal(warned.length, 1)
  })

  it('холодный сбой — undefined, в память не кладётся: следующий просмотр спрашивает снова', async () => {
    const { cache, warned } = setup()
    const up = gate<P | undefined>()
    const cold = Promise.all([cache.load('RU', up.fetch), cache.load('RU', up.fetch)])
    up.answer(undefined)
    assert.deepEqual(await cold, [undefined, undefined])
    assert.equal(up.calls, 1)
    const again = cache.load('RU', up.fetch)
    up.answer(TBANK)
    assert.deepEqual(await again, TBANK)
    assert.equal(up.calls, 2)
    assert.equal(warned.length, 0, 'прежнего нет — и предупреждать не о чем')
  })
})
