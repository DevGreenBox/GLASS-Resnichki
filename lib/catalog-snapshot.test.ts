/**
 * Полнота снимка каталога (аудит E-05, пачка 9а+): несчитанная карточка — не
 * снятый товар, повтор — только на быстрый сбой, срок страницы — по причине,
 * дыра считается поштучно.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  CHECK_MS,
  GONE_MS,
  GOOD_MAX_AGE_MS,
  LIVE_FLIGHT,
  Lanes,
  REFRESH_LANES,
  asAnswer,
  catalogTtl,
  goneWindow,
  settingsTtl,
  listOf,
  outcomeOf,
  readOnRequest,
  NEGATIVE_MS,
  ReadLog,
  PERSIST_MS,
  cartGap,
  listPageTtl,
  longerTtl,
  missOf,
  pageTtl,
  purgeAgainst,
  readLive,
  readThrough,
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

describe('ReadLog и readThrough: сбой, отрицательный кэш и последний удачный ответ (9а+++, 9а4)', () => {
  /** Админка по сценарию: шаги — ответы на запросы по порядку; `asked` — сколько раз спросили. */
  const admin = (
    steps: { ok: boolean; code?: string; data?: unknown; timedOut?: boolean; retryAfter?: number; fetchedAt?: number }[],
  ) => {
    const state = { asked: 0, retries: [] as (null | 'same' | 'short')[] }
    const ask = async (retry: null | 'same' | 'short') => {
      state.asked += 1
      state.retries.push(retry)
      const step = steps.shift()
      if (!step) throw new Error('лишний запрос')
      return step
    }
    return { state, ask }
  }
  const card = { slug: 'dune', name: 'DUNE' }
  const down = { ok: false, code: 'upstream' }

  it('9а4: успех → протухание → 502 в перерисовке → заказ и расчёт работают по последней удачной копии', async () => {
    const log = new ReadLog()
    let t = 0
    const now = () => t
    // Прочитали — удачный ответ в памяти.
    const a = admin([{ ok: true, data: card }])
    assert.deepEqual(await readThrough(log, 'p', a.ask, { now }), { kind: 'fresh', res: { ok: true, data: card } })
    // Запись протухла, перерисовка ISR перечитывает, админка — 502 и на повтор.
    t = 400_000
    const b = admin([down, down])
    // Копия — с причиной: по ней страница поставит короткий срок.
    assert.deepEqual(await readThrough(log, 'p', b.ask, { now }), {
      kind: 'good',
      data: card,
      miss: { kind: 'upstream', persistent: false },
    })
    // Следующие 15 с — ручки расчёта и заказа: та же копия, без запроса (раньше — «не загрузилось» и 502).
    t += 5_000
    const c = admin([])
    assert.equal((await readThrough(log, 'p', c.ask, { now })).kind, 'good')
    assert.equal(c.state.asked, 0)
  })

  it('отрицательный кэш — только адресу без удачного ответа: зависшая карточка не держит 12 с каждый заход', async () => {
    const log = new ReadLog()
    let t = 1000
    const now = () => t
    const a = admin([{ ok: false, code: 'upstream', timedOut: true }])
    const first = await readThrough(log, 'p', a.ask, { now })
    assert.equal(first.kind, 'miss')
    t += NEGATIVE_MS - 1
    const b = admin([])
    assert.deepEqual(await readThrough(log, 'p', b.ask, { now }), {
      kind: 'miss',
      res: null,
      miss: { kind: 'timeout', persistent: false, cached: true },
    })
    assert.equal(b.state.asked, 0)
    // Окно прошло — спрашиваем снова.
    t += 1
    const c = admin([{ ok: true, data: card }])
    assert.equal((await readThrough(log, 'p', c.ask, { now })).kind, 'fresh')
  })

  it('9а4: пока идёт проверка, остальные сразу получают прежний ответ, а не встают в очередь', () => {
    const log = new ReadLog()
    log.answer('p', 0, card)
    log.start('p', 100)
    assert.deepEqual(log.before('p', 5_000), { good: card })
    // Удачного не было — тот же сбой.
    log.fail('q', 0, 10, { kind: 'timeout' })
    log.start('q', NEGATIVE_MS + 100)
    assert.deepEqual(log.before('q', NEGATIVE_MS + 5_000), { miss: { kind: 'timeout', persistent: false } })
    // Пометка не вечная.
    assert.equal(log.before('q', NEGATIVE_MS + 100 + CHECK_MS), null)
  })

  it('9а4: сбой, начатый раньше удачного ответа, его не перетирает', () => {
    const log = new ReadLog()
    // Запрос A ушёл в 0 (медленный), запрос B — в 10 и ответил в 20.
    log.answer('p', 10, card)
    const late = log.fail('p', 0, 12_000, { kind: 'timeout' })
    assert.deepEqual(late.good, { data: card })
    // Сбой не записан: отрицательного окна нет, адрес спрашивают как обычно.
    assert.equal(log.before('p', 12_001), null)
  })

  it('удачный ответ, начатый раньше сбоя, сбой не стирает', () => {
    const log = new ReadLog()
    log.fail('p', 10, 20, { kind: 'upstream' })
    log.answer('p', 0, card)
    // Сбой свежее — окно держится, но отдаётся удачная копия (с причиной окна).
    assert.deepEqual(log.before('p', 25), { good: card, miss: { kind: 'upstream', persistent: false } })
  })

  it('«товара нет» (404) сносит удачную копию: снятый не воскресает при следующем сбое', async () => {
    const log = new ReadLog()
    let t = 0
    const now = () => t
    await readThrough(log, 'p', admin([{ ok: true, data: card }]).ask, { now })
    t = 1000
    await readThrough(log, 'p', admin([{ ok: false, code: 'not-found' }]).ask, { now })
    // В окне памяти 404 (9а8) — тот же ответ «товара нет», без запроса.
    t = 2000
    assert.deepEqual(await readThrough(log, 'p', admin([]).ask, { now }), {
      kind: 'fresh',
      res: { ok: false, code: 'not-found' },
    })
    // После окна админка упала — копии нет: «не загрузилось», а не прежний товар.
    t = 1000 + GONE_MS
    assert.equal((await readThrough(log, 'p', admin([down, down]).ask, { now })).kind, 'miss')
  })

  it('затягивается через PERSIST_MS; лимит ключа — окно не раньше Retry-After', () => {
    const log = new ReadLog()
    assert.equal(log.persistent('a', 0), false)
    assert.equal(log.fail('a', 0, 0, { kind: 'upstream' }).persistent, false)
    assert.equal(log.persistent('a', PERSIST_MS), true)
    log.answer('a', PERSIST_MS, card)
    assert.equal(log.persistent('a', PERSIST_MS * 2), false)
    log.fail('r', 0, 0, { kind: 'rate', retryAfter: 90 })
    assert.ok(log.before('r', 60_000))
    assert.equal(log.before('r', 90_000), null)
  })

  it('9а5: копия меняется только более новой по времени данных (кэш Next отдаёт и старые ответы)', () => {
    const log = new ReadLog()
    const fresh = { slug: 'dune', name: 'NEW' }
    // Свежее чтение: данные от 10 000.
    log.answer('p', 10_000, fresh, 10_000)
    // Начатое позже чтение принесло старую запись кэша данных (данные от 1 000) — копию не трогает.
    log.answer('p', 11_000, card, 1_000)
    log.fail('p', 12_000, 12_100, { kind: 'upstream' })
    assert.deepEqual(log.before('p', 12_200), { good: fresh, miss: { kind: 'upstream', persistent: false } })
  })

  it('9а5: копию старше 6 ч не показываем — как «не загрузилось»', () => {
    const log = new ReadLog()
    log.answer('p', 0, card, 0)
    const failed = log.fail('p', GOOD_MAX_AGE_MS, GOOD_MAX_AGE_MS + 10, { kind: 'upstream' })
    assert.equal(failed.good, undefined)
    assert.deepEqual(log.before('p', GOOD_MAX_AGE_MS + 20), { miss: { kind: 'upstream', persistent: false } })
  })

  it('9а6: протухшая запись кэша данных (Next отдаёт её сразу на динамических страницах) — копия, не свежее чтение', async () => {
    let t = 1_000_000
    const now = () => t
    const staleMs = 360_000
    // Данным 2 минуты — свежее чтение.
    const a = await readThrough(new ReadLog(), 'p', admin([{ ok: true, data: card, fetchedAt: t - 120_000 }]).ask, { now, staleMs })
    assert.equal(a.kind, 'fresh')
    // Данным час — копия: показать можно, корзины по ней не чистятся.
    assert.deepEqual(
      await readThrough(new ReadLog(), 'p', admin([{ ok: true, data: card, fetchedAt: t - 3_600_000 }]).ask, { now, staleMs }),
      { kind: 'good', data: card },
    )
    // Данным больше шести часов — как не загрузилось.
    t = GOOD_MAX_AGE_MS + 10
    const c = await readThrough(new ReadLog(), 'p', admin([{ ok: true, data: card, fetchedAt: 0 }]).ask, { now, staleMs })
    assert.equal(c.kind, 'miss')
  })

  it('9а6: N параллельных чтений неизвестного адреса при зависшей админке — один запрос, один ответ на всех', async () => {
    const log = new ReadLog()
    let asked = 0
    let release: (v: { ok: boolean; code?: string; timedOut?: boolean }) => void = () => {}
    const hang = new Promise<{ ok: boolean; code?: string; timedOut?: boolean }>((r) => (release = r))
    const ask = async () => {
      asked += 1
      return hang
    }
    const reads = Array.from({ length: 5 }, () => readThrough(log, 'p', ask))
    // Админка «отвечает» таймаутом через свои 12 с — здесь сразу.
    release({ ok: false, code: 'upstream', timedOut: true })
    const got = await Promise.all(reads)
    assert.equal(asked, 1)
    for (const r of got) assert.equal(r.kind, 'miss')
  })

  it('9а6: склеенные чтения получают удачный ответ того же запроса', async () => {
    const log = new ReadLog()
    let asked = 0
    const ask = async () => {
      asked += 1
      await new Promise((r) => setTimeout(r, 5))
      return { ok: true, data: card }
    }
    const got = await Promise.all([readThrough(log, 'p', ask), readThrough(log, 'p', ask), readThrough(log, 'p', ask)])
    assert.equal(asked, 1)
    for (const r of got) assert.equal(r.kind, 'fresh')
  })

  it('9а6: свежая копия для ручек — моложе срока по времени данных; старше или из будущего — нет', () => {
    const log = new ReadLog()
    log.answer('p', 1000, card, 1000)
    assert.deepEqual(log.young('p', 1000 + 299_000, 300_000), { data: card })
    assert.equal(log.young('p', 1000 + 300_000, 300_000), undefined)
    assert.equal(log.young('p', 0, 300_000), undefined)
    assert.equal(log.young('q', 1000, 300_000), undefined)
  })

  it('повтор: быстрый сбой — тем же сроком; ответ 200 не того тела — коротким', async () => {
    const a = admin([down, { ok: true, data: card }])
    await readThrough(new ReadLog(), 'p', a.ask)
    assert.deepEqual(a.state.retries, [null, 'same'])
    const b = admin([{ ok: true, data: null }, { ok: true, data: card }])
    await readThrough(new ReadLog(), 'p', b.ask)
    assert.deepEqual(b.state.retries, [null, 'short'])
  })
})

describe('9а8, С-3: «товара нет» (404) помнится окно — снятый товар не перечитывается каждым сбором каталога', () => {
  const card = { slug: 'dune', name: 'DUNE' }
  const gone = { ok: false, code: 'not-found' }

  it('список помнит slug, карточка 404: 50 сборов за минуту — один запрос; после окна — снова спрашиваем', async () => {
    const log = new ReadLog()
    let t = 0
    let asked = 0
    const ask = async () => {
      asked += 1
      return gone
    }
    for (let i = 0; i < 50; i++) {
      t = i * 1_000
      const got = await readThrough(log, 'p', ask, { now: () => t })
      // Каждый раз — тот же ответ «товара нет»: смысл «снят» не меняется.
      assert.deepEqual(got, { kind: 'fresh', res: gone })
    }
    assert.equal(asked, 1)
    t = GONE_MS
    await readThrough(log, 'p', ask, { now: () => t })
    assert.equal(asked, 2)
  })

  it('окно задаёт вызывающий (не дольше срока кэша каталога)', async () => {
    const log = new ReadLog()
    let asked = 0
    const ask = async () => {
      asked += 1
      return gone
    }
    await readThrough(log, 'p', ask, { now: () => 0, goneMs: 20_000 })
    await readThrough(log, 'p', ask, { now: () => 19_999, goneMs: 20_000 })
    assert.equal(asked, 1)
    await readThrough(log, 'p', ask, { now: () => 20_000, goneMs: 20_000 })
    assert.equal(asked, 2)
  })

  it('товар вернулся: удачный ответ, начатый после 404, снимает память; начатый раньше — товар не воскрешает', () => {
    const log = new ReadLog()
    log.notFound('p', 1_000, gone)
    // Чтение ушло в 500 (до 404), вернулось после него с удачной старой карточкой.
    log.answer('p', 500, card, 500)
    assert.deepEqual(log.before('p', 2_000), { gone })
    assert.equal(log.copy('p', 2_000), undefined)
    // Новое чтение (после 404) — товар снова в продаже.
    log.answer('p', 3_000, card, 3_000)
    assert.equal(log.before('p', 3_100), null)
    assert.deepEqual(log.copy('p', 3_100), { at: 3_000, data: card })
  })

  it('404 сносит копию сразу, как и раньше (9а4)', () => {
    const log = new ReadLog()
    log.answer('p', 0, card, 0)
    log.notFound('p', 1_000, gone)
    assert.equal(log.copy('p', 1_001), undefined)
  })
})

describe('9а8, Б-1 и С-2: readLive — каталог на запросе покупательницы из памяти, обновление в фоне', () => {
  const card = { slug: 'dune', name: 'DUNE' }
  const newer = { slug: 'dune', name: 'DUNE 2' }
  const down = { ok: false, code: 'upstream' }
  const TTL_MS = 300_000
  type A = { ok: boolean; code?: string; data?: unknown; timedOut?: boolean; fetchedAt?: number }

  /** Память с удачной копией, чьим данным `age` мс к моменту `t`. */
  const warm = (age: number, t = 1_000_000) => {
    const log = new ReadLog()
    log.answer('p', t - age, card, t - age)
    return log
  }

  it('копия моложе срока кэша — свежа (young), админку не спрашиваем', async () => {
    const log = warm(TTL_MS - 1)
    let asked = 0
    const got = await readLive(log, 'p', async () => (asked++, down), { now: () => 1_000_000, youngMs: TTL_MS })
    assert.deepEqual(got, { kind: 'young', data: card })
    assert.equal(asked, 0)
  })

  it('протухший адрес, админка висит: ответ сразу копией, обновление одно и в фоне — ответ его не ждёт', async () => {
    const log = warm(TTL_MS + 1)
    let asked = 0
    const runs: Promise<unknown>[] = []
    // Админка не отвечает вовсе: обещание не разрешается никогда.
    const ask = () => {
      asked += 1
      return new Promise<A>(() => {})
    }
    const opts = { now: () => 1_000_000, youngMs: TTL_MS, onRefresh: (r: Promise<unknown>) => void runs.push(r) }
    const started = Date.now()
    const got = await Promise.all(Array.from({ length: 50 }, () => readLive(log, 'p', ask, opts)))
    assert.ok(Date.now() - started < 1_000, 'ответ не ждёт обновления')
    for (const r of got) assert.deepEqual(r, { kind: 'good', data: card })
    // 50 одновременных чтений протухшего адреса — один запрос к админке.
    assert.equal(asked, 1)
    assert.equal(runs.length, 1)
  })

  it('протухший адрес: обновление пришло — следующее чтение свежее, и снова без запроса', async () => {
    const log = warm(TTL_MS + 1)
    let asked = 0
    const runs: Promise<unknown>[] = []
    const t = 1_000_000
    const ask = async (): Promise<A> => {
      asked += 1
      return { ok: true, data: newer, fetchedAt: t }
    }
    const opts = { now: () => t, youngMs: TTL_MS, onRefresh: (r: Promise<unknown>) => void runs.push(r) }
    assert.equal((await readLive(log, 'p', ask, opts)).kind, 'good')
    await Promise.all(runs)
    assert.deepEqual(await readLive(log, 'p', ask, opts), { kind: 'young', data: newer })
    assert.equal(asked, 1)
  })

  it('прочитанная карточка отвечает 500: запросов не больше двух (с повтором) на окно отрицательного кэша, копия видна всё время', async () => {
    let t = 1_000_000
    const log = warm(TTL_MS + 1, t)
    let asked = 0
    const runs: Promise<unknown>[] = []
    const ask = async (): Promise<A> => (asked++, down)
    const opts = { now: () => t, youngMs: TTL_MS, onRefresh: (r: Promise<unknown>) => void runs.push(r) }
    // Минута заходов: 10 в секунду (раньше каждый запускал своё обновление кэша данных — ~760 в минуту).
    for (let i = 0; i < 600; i++) {
      t = 1_000_000 + i * 100
      const got = await readLive(log, 'p', ask, opts)
      await Promise.all(runs)
      // Отрицательный кэш не прячет удачную копию (aa1c2d1, 9а4).
      assert.equal(got.kind, 'good')
      assert.deepEqual((got as { data: unknown }).data, card)
    }
    const windows = Math.ceil(60_000 / NEGATIVE_MS)
    assert.ok(asked <= 2 * windows, `спросили ${asked} раз за минуту`)
  })

  it('копия списка старше срока — не повод чистить корзины: снимок по ней «список не прочитан» (9а5)', async () => {
    // Тот же путь, что у сборки каталога: readLive → outcomeOf → listOf → snapshotState → purgeAgainst.
    const page = [{ slug: 'dune' }]
    const read = async (age: number) => {
      const log = new ReadLog()
      log.answer('l', 1_000_000 - age, page, 1_000_000 - age)
      const got = await readLive(log, 'l', () => new Promise<A>(() => {}), { now: () => 1_000_000, youngMs: TTL_MS, list: true })
      const list = listOf([outcomeOf(got)], 100, 200)
      return snapshotState({ listOk: list.ok, listFresh: list.fresh, truncated: list.truncated, listed: list.slugs.length, products: 1, unread: [] })
    }
    const old = await read(TTL_MS + 1)
    assert.equal(old.unread, null)
    assert.equal(purgeAgainst({ products: [], unread: old.unread }), null)
    // Молодая копия — свежая (9а6): по ней чистят.
    const young = await read(TTL_MS - 1)
    assert.deepEqual(young, { ok: true, unread: [], complete: true })
  })

  it('копии нет: обычное чтение со своим таймаутом; параллельные склеиваются между собой, но не с перерисовкой ISR', async () => {
    const log = new ReadLog()
    let isrAsked = 0
    // Перерисовка ISR: запрос через кэш данных повис (Next обновляет запись без нашего таймаута).
    void readThrough(log, 'p', () => (isrAsked++, new Promise<A>(() => {})))
    let asked = 0
    let release: (v: A) => void = () => {}
    const answer = new Promise<A>((r) => (release = r))
    const ask = () => (asked++, answer)
    const reads = Array.from({ length: 5 }, () => readLive(log, 'p', ask, { youngMs: TTL_MS }))
    // Наш запрос «бросается» по таймауту — здесь сразу.
    release({ ok: false, code: 'upstream', timedOut: true })
    const got = await Promise.all(reads)
    assert.equal(isrAsked, 1)
    assert.equal(asked, 1)
    for (const r of got) assert.equal(r.kind, 'miss')
    // Ключ склейки — свой.
    assert.equal(log.flight(LIVE_FLIGHT + 'p'), undefined)
    assert.notEqual(log.flight('p'), undefined)
  })

  it('перерисовка ISR во время фонового обновления на запросе читает сама, а не берёт старую копию', async () => {
    const t = 1_000_000
    const log = warm(TTL_MS + 1, t)
    // Обновление на запросе ушло и висит (раз в срок кэша — по всем карточкам сразу).
    await readLive(log, 'p', () => new Promise<A>(() => {}), { now: () => t, youngMs: TTL_MS })
    let isrAsked = 0
    const fresh = { ok: true, data: newer, fetchedAt: t }
    const got = await readThrough(log, 'p', async () => (isrAsked++, fresh), { now: () => t })
    assert.equal(isrAsked, 1)
    assert.deepEqual(got, { kind: 'fresh', res: fresh })
  })

  it('протухшая копия и снятый товар: 404 из фона — дальше «товара нет», копия не воскресает', async () => {
    const t = 1_000_000
    const log = warm(TTL_MS + 1, t)
    const runs: Promise<unknown>[] = []
    let asked = 0
    const ask = async (): Promise<A> => (asked++, { ok: false, code: 'not-found' })
    const opts = { now: () => t, youngMs: TTL_MS, onRefresh: (r: Promise<unknown>) => void runs.push(r) }
    assert.equal((await readLive(log, 'p', ask, opts)).kind, 'good')
    await Promise.all(runs)
    assert.deepEqual(await readLive(log, 'p', ask, opts), { kind: 'fresh', res: { ok: false, code: 'not-found' } })
    assert.equal(asked, 1)
  })
})

describe('9а8 после ревью, мелочь 1: фоновые обновления — не больше 8 одновременно', () => {
  const card = { slug: 'dune', name: 'DUNE' }
  type A = { ok: boolean; code?: string; data?: unknown; fetchedAt?: number }
  const TTL_MS = 300_000
  const t = 1_000_000

  it('47 протухших карточек: к админке не больше 8 сразу, обновлены все, каждая один раз', async () => {
    const log = new ReadLog()
    const keys = Array.from({ length: 47 }, (_, i) => `/products/c${i}`)
    for (const k of keys) log.answer(k, t - TTL_MS - 1, card, t - TTL_MS - 1)
    const lanes = new Lanes(REFRESH_LANES, 5_000)
    let inflight = 0
    let peak = 0
    const asked = new Map<string, number>()
    const runs: Promise<unknown>[] = []
    const ask = (k: string) => async (): Promise<A> => {
      asked.set(k, (asked.get(k) ?? 0) + 1)
      inflight += 1
      peak = Math.max(peak, inflight)
      await new Promise((r) => setTimeout(r, 5))
      inflight -= 1
      return { ok: true, data: card, fetchedAt: t }
    }
    // Два захода подряд: второй адресов в очередь второй раз не ставит.
    for (let pass = 0; pass < 2; pass++) {
      for (const k of keys) {
        const got = await readLive(log, k, ask(k), { now: () => t, youngMs: TTL_MS, lanes, onRefresh: (r) => void runs.push(r) })
        assert.equal(got.kind, 'good')
      }
    }
    await Promise.all(runs)
    assert.ok(peak <= REFRESH_LANES, `одновременно ${peak}`)
    assert.equal(asked.size, 47)
    assert.ok([...asked.values()].every((n) => n === 1))
    assert.deepEqual(lanes.load(), { busy: 0, queued: 0 })
  })

  it('ждущее места дольше срока пропускается: без запроса, адрес снова можно поставить', async () => {
    const lanes = new Lanes(1, 20)
    let release: () => void = () => {}
    const first = lanes.run('a', () => new Promise<string>((r) => (release = () => r('a'))))
    let ran = false
    const second = await lanes.run('b', async () => ((ran = true), 'b'))
    assert.equal(second, undefined)
    assert.equal(ran, false)
    assert.equal(lanes.has('b'), false)
    release()
    assert.equal(await first, 'a')
    assert.equal(await lanes.run('b', async () => 'b'), 'b')
  })

  it('повторное ревью, П-2: все места заняты висящими карточками — список идёт сразу (запас), карточка ждёт недолго', async () => {
    const lanes = new Lanes(REFRESH_LANES, 20_000)
    const hang = () => new Promise<void>(() => {})
    // Восемь висящих обновлений карточек.
    for (let i = 0; i < REFRESH_LANES; i++) void lanes.run(`card${i}`, hang)
    assert.deepEqual(lanes.load(), { busy: REFRESH_LANES, queued: 0 })
    // Список — первоочередной: у него запас мест.
    assert.equal(await lanes.run('list', async () => 'list', { first: true }), 'list')
    // Ещё одна карточка — ждёт места не дольше своего срока и пропускается.
    const started = Date.now()
    assert.equal(await lanes.run('card9', async () => 'card9', { waitMs: 30 }), undefined)
    assert.ok(Date.now() - started < 1_000)
  })

  it('П-2: место освободилось — первоочередное из очереди раньше обычного', async () => {
    const lanes = new Lanes(1, 5_000, 0)
    let release: () => void = () => {}
    void lanes.run('busy', () => new Promise<void>((r) => (release = r)))
    const order: string[] = []
    const card = lanes.run('card', async () => void order.push('card'))
    const list = lanes.run('list', async () => void order.push('list'), { first: true })
    // Задача стартует на микрозадаче — `release` появится после такта.
    await new Promise((r) => setTimeout(r, 0))
    release()
    await Promise.all([card, list])
    assert.deepEqual(order, ['list', 'card'])
  })

  it('П-2: readLive — у списка и реквизитов (first) обновление не стоит за висящими карточками', async () => {
    const log = new ReadLog()
    log.answer('list', t - TTL_MS - 1, [], t - TTL_MS - 1)
    const lanes = new Lanes(REFRESH_LANES, 20_000)
    for (let i = 0; i < REFRESH_LANES; i++) void lanes.run(`card${i}`, () => new Promise<void>(() => {}))
    let asked = 0
    const runs: Promise<unknown>[] = []
    await readLive(log, 'list', async (): Promise<A> => (asked++, { ok: true, data: [], fetchedAt: t }), {
      now: () => t,
      youngMs: TTL_MS,
      lanes,
      first: true,
      onRefresh: (r) => void runs.push(r),
    })
    await Promise.all(runs)
    assert.equal(asked, 1)
  })

  it('пока ждали места, адрес обновил другой — запроса нет', async () => {
    const log = new ReadLog()
    log.answer('p', t - TTL_MS - 1, card, t - TTL_MS - 1)
    const lanes = new Lanes(1, 5_000)
    let release: () => void = () => {}
    void lanes.run('busy', () => new Promise<void>((r) => (release = r)))
    let asked = 0
    const runs: Promise<unknown>[] = []
    await readLive(log, 'p', async (): Promise<A> => (asked++, { ok: true, data: card, fetchedAt: t }), {
      now: () => t,
      youngMs: TTL_MS,
      lanes,
      onRefresh: (r) => void runs.push(r),
    })
    // Свежий ответ пришёл другим путём (перерисовка ISR), потом освободилось место.
    log.answer('p', t, card, t)
    release()
    await Promise.all(runs)
    assert.equal(asked, 0)
  })
})

describe('9а8 после ревью: правила памяти (мелочи 3, 4, 5, 7) и ответ реквизитов', () => {
  const card = { slug: 'dune', name: 'DUNE' }
  type A = { ok: boolean; status?: number; code?: string; data?: unknown; fetchedAt?: number }

  it('мелочь 3: 404 страницы списка — сбой, а не «товаров нет»: копия списка видна, памяти 404 нет', async () => {
    const log = new ReadLog()
    const list = [{ slug: 'dune' }]
    log.answer('l', 0, list, 0)
    let asked = 0
    const notFound = async (): Promise<A> => (asked++, { ok: false, code: 'not-found' })
    const got = await readThrough(log, 'l', notFound, { list: true, valid: Array.isArray, now: () => 1_000 })
    assert.deepEqual(got, { kind: 'good', data: list, miss: { kind: 'upstream', persistent: false } })
    // Быстрый сбой — с одним повтором, как у списка всегда.
    assert.equal(asked, 2)
    assert.deepEqual(log.copy('l', 1_000), { at: 0, data: list })
    // После окна отрицательного кэша спрашиваем снова — не через минуту памяти 404.
    await readThrough(log, 'l', notFound, { list: true, valid: Array.isArray, now: () => 1_000 + NEGATIVE_MS + 10 })
    assert.equal(asked, 4)
    // У карточки 404 — по-прежнему «товара нет».
    assert.equal(missOf({ ok: false, code: 'not-found' }), null)
    assert.deepEqual(missOf({ ok: false, code: 'not-found' }, undefined, true), { kind: 'upstream' })
  })

  it('мелочь 4: срок кэша и окно 404 — одно правило: минута, но не дольше срока', () => {
    assert.equal(catalogTtl(undefined), 300)
    assert.equal(catalogTtl('20'), 20)
    assert.equal(catalogTtl('abc'), 300)
    assert.equal(catalogTtl('-5'), 300)
    assert.equal(goneWindow(300), GONE_MS)
    assert.equal(goneWindow(20), 20_000)
    assert.equal(goneWindow(0), 0)
  })

  it('16: реквизиты и контакты — не дольше минуты: «появится на сайте в течение минуты» (подсказка админки)', () => {
    // Тестировщик сохранил соцсети и стёр их через 1 мин 40 с — при пяти минутах кэша сайт их не показал.
    assert.equal(settingsTtl(undefined), 60)
    assert.equal(settingsTtl('300'), 60)
    // Короче минуты и «без кэша» — как у каталога.
    assert.equal(settingsTtl('20'), 20)
    assert.equal(settingsTtl('0'), 0)
    assert.equal(settingsTtl('abc'), 60)
  })

  it('мелочь 5: ответ чтения на запросе не снимает пометку проверки перерисовки ISR', async () => {
    const log = new ReadLog()
    log.answer('p', 0, card, 0)
    // Перерисовка ISR проверяет адрес (её запрос висит).
    log.start('p', 1_000)
    // Чтение на запросе (своя пометка) ответило.
    await readThrough(log, 'p', async (): Promise<A> => ({ ok: true, data: card, fetchedAt: 1_500 }), {
      flight: LIVE_FLIGHT + 'p',
      now: () => 1_500,
    })
    // Пометка ISR на месте: её читатели получают копию, а не встают за висящим запросом.
    assert.deepEqual(log.before('p', 2_000), { good: card })
    assert.equal(log.before('p', 2_000, GONE_MS, LIVE_FLIGHT + 'p'), null)
  })

  it('мелочь 7: срок кэша 0 — каждое чтение на запросе к админке (свежее), а не копия', async () => {
    const log = new ReadLog()
    let asked = 0
    const ask = async (): Promise<A> => (asked++, { ok: true, data: card, fetchedAt: 1_000 })
    for (const now of [1_000, 1_001, 1_002]) {
      assert.equal((await readOnRequest(log, 'p', ask, { youngMs: 0, now: () => now })).kind, 'fresh')
    }
    assert.equal(asked, 3)
    // Срок больше нуля — молодая копия без запроса.
    assert.equal((await readOnRequest(log, 'p', ask, { youngMs: 60_000, now: () => 1_003 })).kind, 'young')
    assert.equal(asked, 3)
  })

  it('реквизиты (getSettings): копия любого возраста — как удачный ответ, сбой без запроса — 502', async () => {
    assert.deepEqual(asAnswer({ kind: 'young', data: { a: 1 } }), { ok: true, status: 200, data: { a: 1 } })
    assert.deepEqual(asAnswer({ kind: 'good', data: { a: 1 } }), { ok: true, status: 200, data: { a: 1 } })
    assert.deepEqual(asAnswer({ kind: 'fresh', res: { ok: false, status: 404, code: 'not-found' } }), {
      ok: false,
      status: 404,
      code: 'not-found',
    })
    assert.deepEqual(asAnswer({ kind: 'miss', res: null, miss: { kind: 'timeout', persistent: false, cached: true } }), {
      ok: false,
      status: 502,
      code: 'upstream',
    })
    // Настройки висят, копия протухла: ответ сразу копией, обновление в фоне.
    const log = new ReadLog()
    log.answer('/settings', 0, { contacts: { phone: '1' } }, 0)
    const started = Date.now()
    const got = await readOnRequest(log, '/settings', () => new Promise<A>(() => {}), { youngMs: 300_000, now: () => 400_000 })
    assert.ok(Date.now() - started < 1_000)
    assert.deepEqual(asAnswer(got), { ok: true, status: 200, data: { contacts: { phone: '1' } } })
  })
})

describe('listOf: страницы списка → slug-и (сборка каталога, lib/admik-catalog)', () => {
  const page = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ slug: ` s${from + i} ` }))
  const ok = (data: unknown) => ({ res: { ok: true, status: 200, data }, miss: null })
  it('короткая страница — конец; slug-и обрезаны, пустые пропущены', () => {
    const got = listOf([ok([...page(2), { slug: '' }, {}])], 100, 200)
    assert.deepEqual(got, { done: true, slugs: ['s0', 's1'], ok: true, truncated: false, fresh: true, miss: null })
  })
  it('полная страница — читать дальше; потолок — обрезано, хвоста не видели', () => {
    assert.equal(listOf([ok(page(100))], 100, 200).done, false)
    const got = listOf([ok(page(100)), ok(page(100, 100))], 100, 200)
    assert.equal(got.truncated, true)
    assert.equal(got.slugs.length, 200)
  })
  it('страница не массивом или сбой — список не прочитан; из копии — не свежий, с причиной', () => {
    assert.equal(listOf([ok({ items: [] })], 100, 200).ok, false)
    const miss = { kind: 'timeout' as const, persistent: false }
    assert.deepEqual(listOf([{ res: { ok: false, code: 'upstream' }, miss }], 100, 200).miss, miss)
    const copy = listOf([{ ...ok(page(1)), copy: { miss } }], 100, 200)
    assert.equal(copy.fresh, false)
    assert.deepEqual(copy.miss, miss)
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
  const base = { listOk: true, listFresh: true, truncated: false, listed: 3, products: 3, unread: [] as string[] }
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
  it('9а5: список из копии в памяти — показываем, но судить о составе не по чему: unread null', () => {
    // В копии может не быть новинки: корзины по ней не чистятся, 404 и «снято» не говорятся.
    assert.deepEqual(snapshotState({ ...base, listFresh: false }), { ok: true, unread: null, complete: false })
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

describe('«Обновить через N с» — честный отсчёт до конца срока копии (пачка 9а4)', () => {
  for (const lang of LOCALES) {
    it(`${lang}: в тексте есть место для секунд`, () => {
      assert.match(CONTENT[lang].cart.refreshIn, /\{n\}/)
    })
  }
})
