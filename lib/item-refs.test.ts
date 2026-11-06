/**
 * Позиции корзины → позиции админки по соответствию slug → uuid (пачка 9а8
 * после ревью, Р-1): по копии соответствия «снято» не говорят, заказ — только
 * по свежему.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { LIVE_FLIGHT, ReadLog, readFresh, readLive } from './catalog-snapshot.ts'
import { REF_WAIT_MS, lineFor, refOf, resolveWith, staleRefused, toRef, type RefGot } from './item-refs.ts'

/** Карточка админки DUNE: в копии — два варианта, в свежей — ещё D-14D. */
const OLD = { id: 'p-1', variants: [{ id: 'v-10', sku: 'D-10C' }, { id: 'v-12', sku: 'D-12D' }] }
const NEW = { id: 'p-1', variants: [...OLD.variants, { id: 'v-14', sku: 'D-14D' }] }
const two = () => 2

describe('refOf: что вернуло чтение соответствия', () => {
  it('свежее — соответствие; копия (в том числе «свежее не удалось») — с пометкой stale', () => {
    assert.deepEqual(refOf({ kind: 'young', data: OLD }), toRef(OLD))
    assert.deepEqual(refOf({ kind: 'fresh', res: { ok: true, data: OLD } }), toRef(OLD))
    assert.deepEqual(refOf({ kind: 'good', data: OLD }), { ...toRef(OLD), stale: true })
  })
  it('копия без id — не «снято», а upstream; свежий ответ без id — «снято»', () => {
    assert.deepEqual(refOf({ kind: 'good', data: {} }), { ok: false, code: 'upstream' })
    assert.deepEqual(refOf({ kind: 'young', data: {} }), { ok: false, code: 'unavailable' })
  })
  it('404 — «снято»; отказ админки — его код со сроком; сбой без запроса — по причине', () => {
    assert.deepEqual(refOf({ kind: 'fresh', res: { ok: false, code: 'not-found' } }), { ok: false, code: 'unavailable' })
    assert.deepEqual(refOf({ kind: 'miss', res: { ok: false, code: 'rate', retryAfter: 30 }, miss: { kind: 'rate' } }), {
      ok: false,
      code: 'rate',
      retryAfter: 30,
    })
    assert.deepEqual(refOf({ kind: 'miss', res: null, miss: { kind: 'rate', retryAfter: 45 } }), { ok: false, code: 'rate', retryAfter: 45 })
    assert.deepEqual(refOf({ kind: 'miss', res: null, miss: { kind: 'refused' } }), { ok: false, code: 'not-configured' })
    assert.deepEqual(refOf({ kind: 'miss', res: null, miss: { kind: 'timeout' } }), { ok: false, code: 'upstream' })
  })
})

describe('lineFor: позиция по соответствию', () => {
  const ref = (toRef(OLD) as Extract<RefGot, { ok: true }>).ref
  it('по артикулу; нет артикула и вариантов несколько — позиции нет', () => {
    assert.deepEqual(lineFor(ref, { sku: 'D-12D', qty: 2 }, 2), { variantId: 'v-12', qty: 2 })
    assert.equal(lineFor(ref, { sku: 'D-14D', qty: 1 }, 3), null)
  })
  it('один вариант и у нас один — тот же товар; вариантов нет — по id товара', () => {
    assert.deepEqual(lineFor({ productId: 'p', variants: [{ id: 'v', sku: 'X' }] }, { sku: 'Y', qty: 1 }, 1), { variantId: 'v', qty: 1 })
    assert.deepEqual(lineFor({ productId: 'p', variants: [] }, { sku: 'Y', qty: 1 }, 0), { productId: 'p', qty: 1 })
  })
})

describe('resolveWith: по копии соответствия не судят (Р-1)', () => {
  /** Соответствие по сценарию: что отдаёт память (копия или свежее) и что приходит, когда ждём свежее. */
  const refs = (mem: RefGot, freshly: RefGot) => {
    const calls: boolean[] = []
    return { calls, ref: async (_slug: string, fresh: boolean) => (calls.push(fresh), fresh ? freshly : mem) }
  }
  const stale = { ...(toRef(OLD) as Extract<RefGot, { ok: true }>), stale: true as const }
  const freshNew = toRef(NEW)
  const item = [{ slug: 'dune', sku: 'D-14D', qty: 1 }]

  it('сценарий А: в копии нет нового варианта — ждём свежее и разворачиваем, а не «снято»', async () => {
    const r = refs(stale, freshNew)
    assert.deepEqual(await resolveWith(item, two, r.ref), { ok: true, lines: [{ variantId: 'v-14', qty: 1 }], stale: [] })
    assert.deepEqual(r.calls, [false, true])
  })
  it('не дождались свежего — 502 «повторите» (upstream), а не 422 «снято с продажи»', async () => {
    const r = refs(stale, { ok: false, code: 'upstream' })
    assert.deepEqual(await resolveWith(item, two, r.ref), { ok: false, code: 'upstream', slugs: [] })
  })
  it('свежее соответствие тоже без варианта — тогда «снято»', async () => {
    const r = refs(stale, toRef(OLD))
    assert.deepEqual(await resolveWith(item, two, r.ref), { ok: false, code: 'unavailable', slugs: ['dune'] })
  })
  it('расчёт по копии, где позиция есть, — без ожидания, slug назван среди развёрнутых по копии', async () => {
    const r = refs(stale, freshNew)
    const got = await resolveWith([{ slug: 'dune', sku: 'D-10C', qty: 1 }], two, r.ref)
    assert.deepEqual(got, { ok: true, lines: [{ variantId: 'v-10', qty: 1 }], stale: ['dune'] })
    assert.deepEqual(r.calls, [false])
  })
  it('заказ (fresh): свежее пришло — по нему, а не по копии (slug мог уйти другому товару)', async () => {
    const moved = toRef({ id: 'p-2', variants: [{ id: 'v-new', sku: 'D-10C' }] })
    const r = refs(stale, moved)
    const got = await resolveWith([{ slug: 'dune', sku: 'D-10C', qty: 1 }], two, r.ref, { fresh: true })
    assert.deepEqual(got, { ok: true, lines: [{ variantId: 'v-new', qty: 1 }], stale: [] })
    assert.deepEqual(r.calls, [true])
  })
  it('повторное ревью, П-1: заказ, свежее не удалось (карточка висит) — по копии, строка названа «из копии»', async () => {
    const r = refs(stale, stale)
    const got = await resolveWith([{ slug: 'dune', sku: 'D-10C', qty: 1 }], two, r.ref, { fresh: true })
    assert.deepEqual(got, { ok: true, lines: [{ variantId: 'v-10', qty: 1 }], stale: ['dune'] })
    assert.deepEqual(r.calls, [true])
  })
  it('П-1: заказ, свежее не удалось, а в копии позиции нет — 502 «повторите» с её названием, а не «снято»', async () => {
    const r = refs(stale, stale)
    assert.deepEqual(await resolveWith(item, two, r.ref, { fresh: true }), { ok: false, code: 'upstream', slugs: ['dune'] })
  })
  it('третье ревью: расчёт, в копии позиции нет и свежее не удалось — 502 с её названием', async () => {
    const r = refs(stale, stale)
    assert.deepEqual(await resolveWith(item, two, r.ref), { ok: false, code: 'upstream', slugs: ['dune'] })
    assert.deepEqual(r.calls, [false, true])
  })
  it('третье ревью: одна позиция не развернулась по копии, а по другой админка не ответила вовсе — без названий', async () => {
    const ref = async (slug: string) => (slug === 'dune' ? stale : ({ ok: false, code: 'upstream' } as RefGot))
    const got = await resolveWith([{ slug: 'dune', sku: 'D-14D', qty: 1 }, { slug: 'tulum', sku: 'T-1', qty: 1 }], two, ref)
    assert.deepEqual(got, { ok: false, code: 'upstream', slugs: [] })
  })
  it('П-1: заказ, свежее пришло и позиции в нём нет — «снято» (422), как раньше', async () => {
    const r = refs(stale, toRef(OLD))
    assert.deepEqual(await resolveWith(item, two, r.ref, { fresh: true }), { ok: false, code: 'unavailable', slugs: ['dune'] })
  })
  it('404 и лимит — как раньше: «снято» по имени и 429 со сроком', async () => {
    assert.deepEqual(await resolveWith(item, two, async () => ({ ok: false, code: 'unavailable' })), {
      ok: false,
      code: 'unavailable',
      slugs: ['dune'],
    })
    assert.deepEqual(await resolveWith(item, two, async () => ({ ok: false, code: 'rate', retryAfter: 9 })), {
      ok: false,
      code: 'rate',
      slugs: [],
      retryAfter: 9,
    })
  })
})

describe('readFresh: свежий ответ, а не удалось — копия с причиной (Р-1, П-1)', () => {
  type A = { ok: boolean; code?: string; data?: unknown; fetchedAt?: number }
  const TTL = 600_000
  const t = 10_000_000
  const old = () => {
    const log = new ReadLog()
    log.answer('p', t - TTL - 1, OLD, t - TTL - 1)
    return log
  }

  it('копия старше срока — ждём обновление и отдаём его', async () => {
    const got = await readFresh(old(), 'p', async (): Promise<A> => ({ ok: true, data: NEW, fetchedAt: t }), {
      now: () => t,
      youngMs: TTL,
      waitMs: REF_WAIT_MS,
    })
    assert.deepEqual(got, { kind: 'fresh', res: { ok: true, data: NEW, fetchedAt: t } })
  })
  it('админка висит — не дольше waitMs, и это копия с причиной timeout (свежее не удалось), а не «нет»', async () => {
    const started = Date.now()
    const got = await readFresh(old(), 'p', () => new Promise<A>(() => {}), { now: () => t, youngMs: TTL, waitMs: 30 })
    assert.deepEqual(got, { kind: 'good', data: OLD, miss: { kind: 'timeout', persistent: false } })
    assert.ok(Date.now() - started < 1_000)
  })
  it('обновление уже идёт (фон на запросе) — ждём его, второго запроса нет', async () => {
    const log = old()
    let asked = 0
    let release: (v: A) => void = () => {}
    const ask = () => (asked++, new Promise<A>((r) => (release = r)))
    await readLive(log, 'p', ask, { now: () => t, youngMs: TTL })
    assert.notEqual(log.flight(LIVE_FLIGHT + 'p'), undefined)
    const waiting = readFresh(log, 'p', ask, { now: () => t, youngMs: TTL, waitMs: REF_WAIT_MS })
    release({ ok: true, data: NEW, fetchedAt: t })
    assert.equal((await waiting).kind, 'fresh')
    assert.equal(asked, 1)
  })
  it('обновление не удалось (5xx) — копия с пометкой stale, а не свежий ответ', async () => {
    const got = await readFresh(old(), 'p', async (): Promise<A> => ({ ok: false, code: 'upstream' }), {
      now: () => t,
      youngMs: TTL,
      waitMs: REF_WAIT_MS,
    })
    assert.equal(got.kind, 'good')
    assert.deepEqual(refOf(got as { kind: 'good'; data: unknown }), { ...toRef(OLD), stale: true })
  })
  it('адрес в окне сбоя — копия сразу, без запроса', async () => {
    const log = old()
    log.fail('p', t - 1_000, t - 500, { kind: 'upstream' })
    let asked = 0
    const got = await readFresh(log, 'p', async (): Promise<A> => (asked++, { ok: true, data: NEW }), { now: () => t, youngMs: TTL, waitMs: REF_WAIT_MS })
    assert.equal(got.kind, 'good')
    assert.equal(asked, 0)
  })
  it('П-1 целиком: карточка висит, соответствию 12 минут — заказ разворачивается по копии за waitMs', async () => {
    const log = new ReadLog()
    log.answer('p', t - 12 * 60_000, OLD, t - 12 * 60_000)
    const ref = async (_slug: string, fresh: boolean) =>
      refOf(
        fresh
          ? await readFresh(log, 'p', () => new Promise<A>(() => {}), { now: () => t, youngMs: TTL, waitMs: 30 })
          : await readLive(log, 'p', () => new Promise<A>(() => {}), { now: () => t, youngMs: TTL }),
      )
    const got = await resolveWith([{ slug: 'dune', sku: 'D-12D', qty: 1 }], two, ref, { fresh: true })
    assert.deepEqual(got, { ok: true, lines: [{ variantId: 'v-12', qty: 1 }], stale: ['dune'] })
  })
  it('молодая копия — сразу; копии нет — обычное чтение', async () => {
    const log = new ReadLog()
    log.answer('p', t - 1_000, OLD, t - 1_000)
    assert.deepEqual(await readFresh(log, 'p', async (): Promise<A> => ({ ok: true }), { now: () => t, youngMs: TTL, waitMs: 10 }), {
      kind: 'young',
      data: OLD,
    })
    const cold = await readFresh(new ReadLog(), 'p', async (): Promise<A> => ({ ok: true, data: NEW, fetchedAt: t }), {
      now: () => t,
      youngMs: TTL,
      waitMs: 10,
    })
    assert.equal(cold.kind, 'fresh')
  })
})

describe('staleRefused: отказ админки по строке из копии — «повторите», а не «снято» (П-1)', () => {
  it('админка назвала позицию из копии — «повторите» с её названием', () => {
    assert.deepEqual(staleRefused(['dune'], ['dune']), ['dune'])
    assert.deepEqual(staleRefused(['dune', 'tulum'], ['dune']), ['dune'])
  })
  it('назвала позицию по свежему соответствию — «снято» в силе', () => {
    assert.equal(staleRefused(['tulum'], ['dune']), null)
    assert.equal(staleRefused(['tulum'], []), null)
  })
  it('не назвала ни одной (старая админка): у заказа — все строки из копии, у расчёта — ничего', () => {
    assert.deepEqual(staleRefused([], ['dune', 'tulum'], true), ['dune', 'tulum'])
    assert.equal(staleRefused([], ['dune']), null)
  })
})
