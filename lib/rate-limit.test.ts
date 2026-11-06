/**
 * Лимит по IP на ручках витрины (аудит D-01) и разбор «слишком много
 * запросов» (D-02): окно, бюджеты по ручкам, вытеснение, IP из заголовков,
 * срок повтора.
 * Запуск: `pnpm test` (встроенный `node --test`, Node исполняет .ts сам).
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  BUDGETS,
  LIMIT_MAX_KEYS as LIMIT_MAX,
  Limiter,
  SHARED_ENV,
  SHARED_KEY,
  clientIp,
  ipKey,
  limiter,
  sharedBudgets,
  sharedLimiter,
} from './rate-limit.ts'
import { RATE_WAIT_DEFAULT, payFailure, rateRefusal, rateWait, refusalRetryAfter, waitFor } from './checkout-pay.ts'
import { CONTENT } from './content.ts'
import { COLLAB_UI } from './collab.ts'
import { MANAGER_ORDER_UI } from './manager-order.ts'
import { LOCALES } from './i18n.ts'

/** Часы, которые двигает тест. */
function clock(start = 1_000_000) {
  let t = start
  return { now: () => t, go: (ms: number) => (t += ms) }
}

const headers = (h: Record<string, string>) => new Headers(h)

describe('Limiter: окно', () => {
  const budgets = { cities: { limit: 3, windowMs: 60_000 } }

  it('в окне проходит ровно бюджет, следующий — отказ со сроком до конца окна', () => {
    const c = clock()
    const l = new Limiter(budgets, 100, c.now)
    for (let i = 0; i < 3; i++) assert.deepEqual(l.hit('cities', '1.1.1.1'), { ok: true })
    c.go(15_000)
    assert.deepEqual(l.hit('cities', '1.1.1.1'), { ok: false, retryAfter: 45, first: true })
  })

  it('первый отказ в окне помечен, следующие — нет', () => {
    const c = clock()
    const l = new Limiter(budgets, 100, c.now)
    for (let i = 0; i < 3; i++) l.hit('cities', '1.1.1.1')
    assert.equal((l.hit('cities', '1.1.1.1') as { first: boolean }).first, true)
    assert.equal((l.hit('cities', '1.1.1.1') as { first: boolean }).first, false)
  })

  it('срок повтора убывает и не меньше секунды', () => {
    const c = clock()
    const l = new Limiter(budgets, 100, c.now)
    for (let i = 0; i < 3; i++) l.hit('cities', '1.1.1.1')
    c.go(59_900)
    assert.deepEqual(l.hit('cities', '1.1.1.1'), { ok: false, retryAfter: 1, first: true })
  })

  it('окно кончилось — бюджет снова целиком', () => {
    const c = clock()
    const l = new Limiter(budgets, 100, c.now)
    for (let i = 0; i < 5; i++) l.hit('cities', '1.1.1.1')
    c.go(60_000)
    for (let i = 0; i < 3; i++) assert.equal(l.hit('cities', '1.1.1.1').ok, true)
    assert.equal(l.hit('cities', '1.1.1.1').ok, false)
  })

  it('у каждого IP и каждой ручки своё окно', () => {
    const c = clock()
    const l = new Limiter({ ...budgets, pvz: { limit: 1, windowMs: 60_000 } }, 100, c.now)
    for (let i = 0; i < 3; i++) l.hit('cities', '1.1.1.1')
    assert.equal(l.hit('cities', '1.1.1.1').ok, false)
    assert.equal(l.hit('cities', '2.2.2.2').ok, true)
    assert.equal(l.hit('pvz', '1.1.1.1').ok, true)
  })

  it('незнакомая ручка не ограничивается', () => {
    const l = new Limiter(budgets, 100)
    for (let i = 0; i < 10; i++) assert.equal(l.hit('admin', '1.1.1.1').ok, true)
    assert.equal(l.size, 0)
  })
})

describe('Limiter: бюджеты ручек', () => {
  /** Сколько запросов подряд с одного IP пройдёт по боевым бюджетам. */
  const passes = (route: keyof typeof BUDGETS) => {
    const l = new Limiter(BUDGETS, 100, clock().now)
    let n = 0
    while (l.hit(route, '1.1.1.1').ok) n++
    return n
  }

  it('подсказки и расчёт — чаще всего, пункты выдачи реже', () => {
    assert.equal(passes('cities'), 40)
    assert.equal(passes('quote'), 40)
    assert.equal(passes('pvz'), 20)
  })

  it('опрос статуса заказа (раз в 5 с, 12 в минуту на вкладку) в бюджет укладывается', () => {
    assert.ok(BUDGETS.status.windowMs === 60_000 && passes('status') >= 2 * 12)
  })

  it('заказ и оплата — по десять за 10 минут', () => {
    assert.equal(passes('order'), 10)
    assert.equal(passes('pay'), 10)
    assert.equal(BUDGETS.order.windowMs, 600_000)
  })

  it('подписка и заявка — по пять за 10 минут', () => {
    assert.equal(passes('subscribe'), 5)
    assert.equal(passes('collab'), 5)
    assert.equal(passes('manager'), 5)
    assert.equal(BUDGETS.manager.windowMs, 600_000)
    assert.equal(BUDGETS.subscribe.windowMs, 600_000)
  })

  it('заказ после 10 отказов ждёт до конца 10-минутного окна', () => {
    const c = clock()
    const l = new Limiter(BUDGETS, 100, c.now)
    for (let i = 0; i < 10; i++) l.hit('order', '1.1.1.1')
    c.go(60_000)
    assert.deepEqual(l.hit('order', '1.1.1.1'), { ok: false, retryAfter: 540, first: true })
  })
})

describe('Limiter: вытеснение', () => {
  const budgets = { cities: { limit: 1, windowMs: 60_000 }, order: { limit: 1, windowMs: 600_000 } }

  it('таблица не растёт выше предела', () => {
    const l = new Limiter(budgets, 50, clock().now)
    for (let i = 0; i < 1000; i++) l.hit('cities', `10.0.${i >> 8}.${i & 255}`)
    assert.ok(l.size <= 50, `окон ${l.size}`)
  })

  it('вытесняются самые старые окна, свежие остаются', () => {
    const c = clock()
    const l = new Limiter(budgets, 10, c.now)
    for (let i = 0; i < 10; i++) {
      l.hit('order', `10.0.0.${i}`)
      c.go(1000)
    }
    l.hit('order', '10.0.1.1')
    // Самое старое окно ушло — его IP снова с полным бюджетом.
    assert.equal(l.hit('order', '10.0.0.0').ok, true)
    // Свежее окно на месте — второй запрос отвергнут.
    assert.equal(l.hit('order', '10.0.0.9').ok, false)
  })

  it('сначала уходят закрытые окна, а не открытые', () => {
    const c = clock()
    const l = new Limiter(budgets, 10, c.now)
    // Пять минутных окон (закроются) и пять 10-минутных (открыты).
    for (let i = 0; i < 5; i++) l.hit('cities', `10.0.0.${i}`)
    for (let i = 0; i < 5; i++) l.hit('order', `10.0.1.${i}`)
    c.go(61_000)
    l.hit('order', '10.0.2.1')
    assert.equal(l.size, 6)
    for (let i = 0; i < 5; i++) assert.equal(l.hit('order', `10.0.1.${i}`).ok, false)
  })
})

describe('limiter(): один на процесс', () => {
  it('повторный вызов — та же таблица', () => {
    assert.equal(limiter(), limiter())
  })
})

describe('clientIp: IP покупателя', () => {
  it('последний адрес X-Forwarded-For — его ставит Caddy; первый подделывается', () => {
    assert.equal(clientIp(headers({ 'x-forwarded-for': '6.6.6.6, 203.0.113.7' })), '203.0.113.7')
    assert.equal(clientIp(headers({ 'x-forwarded-for': '203.0.113.7' })), '203.0.113.7')
    assert.equal(clientIp(headers({ 'x-forwarded-for': '1.1.1.1,2.2.2.2 , 203.0.113.7 ,' })), '203.0.113.7')
  })

  it('порт и скобки снимаются', () => {
    assert.equal(clientIp(headers({ 'x-forwarded-for': '203.0.113.7:51234' })), '203.0.113.7')
    assert.equal(clientIp(headers({ 'x-forwarded-for': '[2001:db8::1]:443' })), '2001:db8:0:0::/64')
  })

  it('X-Real-IP не читается: его клиент присылает сам', () => {
    assert.equal(clientIp(headers({ 'x-real-ip': '9.9.9.9' })), 'unknown')
    assert.equal(clientIp(headers({ 'x-real-ip': '9.9.9.9', 'x-forwarded-for': '203.0.113.7' })), '203.0.113.7')
  })

  it('мусор и пустой заголовок — одно общее окно unknown', () => {
    assert.equal(clientIp(headers({})), 'unknown')
    assert.equal(clientIp(headers({ 'x-forwarded-for': 'evil' })), 'unknown')
    assert.equal(clientIp(headers({ 'x-forwarded-for': '1.2.3.4, evil' })), 'unknown')
    assert.equal(clientIp(headers({ 'x-forwarded-for': ' , ' })), 'unknown')
  })
})

describe('ipKey: IPv6 — сетью /64', () => {
  it('адреса одной /64 — одно окно, разных — разные', () => {
    assert.equal(ipKey('2001:db8:aa:bb::1'), ipKey('2001:0db8:00aa:00bb:ffff:1:2:3'))
    assert.notEqual(ipKey('2001:db8:aa:bb::1'), ipKey('2001:db8:aa:bc::1'))
    assert.equal(ipKey('2001:db8:aa:bb::1'), '2001:db8:aa:bb::/64')
  })

  it('сокращения разворачиваются', () => {
    assert.equal(ipKey('::1'), '0:0:0:0::/64')
    assert.equal(ipKey('2001:db8::'), '2001:db8:0:0::/64')
    assert.equal(ipKey('FE80::1%eth0'), 'fe80:0:0:0::/64')
    assert.equal(ipKey('64:ff9b::192.0.2.1'), '64:ff9b:0:0::/64')
  })

  it('IPv4 внутри IPv6 — это IPv4; IPv4 — как есть', () => {
    assert.equal(ipKey('::ffff:203.0.113.7'), '203.0.113.7')
    assert.equal(ipKey('203.0.113.7'), '203.0.113.7')
  })
})

describe('429 от админки: срок не теряется', () => {
  const now = Date.parse('2026-11-04T12:00:00Z')

  it('Retry-After числом и датой', () => {
    assert.equal(refusalRetryAfter(429, '17', now), 17)
    assert.equal(refusalRetryAfter(429, 'Wed, 04 Nov 2026 12:00:30 GMT', now), 30)
  })

  it('429 без срока — минута, окно ключа админки', () => {
    assert.equal(refusalRetryAfter(429, null, now), RATE_WAIT_DEFAULT)
    assert.equal(refusalRetryAfter(429, 'мусор', now), 60)
    assert.equal(refusalRetryAfter(429, '0', now), 60)
  })

  it('у других отказов срок — только названный', () => {
    assert.equal(refusalRetryAfter(409, '1800', now), 1800)
    assert.equal(refusalRetryAfter(409, null, now), null)
    assert.equal(refusalRetryAfter(502, null, now), null)
  })
})

describe('rate в браузере: срок и слова', () => {
  it('срок — из поля retryAfter ответа ручки; нет или мусор — минута', () => {
    assert.equal(rateWait({ error: 'rate', retryAfter: 12 }), 12)
    assert.equal(rateWait({ error: 'rate', retryAfter: 2.2 }), 3)
    assert.equal(rateWait({ error: 'rate' }), 60)
    assert.equal(rateWait({ error: 'rate', retryAfter: '12' }), 60)
    assert.equal(rateWait({ error: 'rate', retryAfter: -5 }), 60)
    assert.equal(rateWait(null), 60)
    assert.equal(rateWait({ error: 'rate', retryAfter: 1e9 }), 86_400)
  })

  it('меньше минуты — секундами, дальше — минутами вверх', () => {
    const u = { sec: '{n} с', min: '{n} мин' }
    assert.equal(waitFor(40, u), '40 с')
    assert.equal(waitFor(59, u), '59 с')
    assert.equal(waitFor(60, u), '1 мин')
    assert.equal(waitFor(61, u), '2 мин')
    assert.equal(waitFor(540, u), '9 мин')
  })

  it('проверка промокода в корзине на 429 — «повторите через N с», а не «магазин не ответил»', () => {
    assert.equal(rateRefusal({ error: 'rate', retryAfter: 17 }), 17)
    assert.equal(rateRefusal({ error: 'rate' }), RATE_WAIT_DEFAULT)
    // Другой отказ или не ответ ручки — не лимит: остаётся «магазин не ответил».
    assert.equal(rateRefusal({ error: 'upstream' }), undefined)
    assert.equal(rateRefusal(null), undefined)
    assert.equal(rateRefusal('<html>'), undefined)
  })

  it('кнопка «Оплатить» на 429 говорит «повторите через», а не «не удалось»', () => {
    assert.deepEqual(payFailure(429, { error: 'rate', retryAfter: 30 }, true), { kind: 'rate', seconds: 30 })
    assert.deepEqual(payFailure(429, { error: 'rate' }, false, true, 'prodamus'), { kind: 'rate', seconds: 60 })
  })

  it('у каждого языка — текст отказа со сроком и единицы срока', () => {
    for (const lang of LOCALES) {
      const c = CONTENT[lang].checkout
      assert.match(c.errRate, /\{wait\}/, lang)
      assert.match(c.wait.sec, /\{n\}/, lang)
      assert.match(c.wait.min, /\{n\}/, lang)
      assert.match(CONTENT[lang].footer.subscribeRate, /\{wait\}/, lang)
      assert.match(COLLAB_UI[lang].rate, /\{wait\}/, lang)
      assert.match(MANAGER_ORDER_UI[lang].rate, /\{wait\}/, lang)
    }
  })
})

/* ─── Общий бюджет подсказок и пунктов выдачи (3-load.md, L4b) ───────────── */

describe('Общий бюджет на справочники СДЭК — на все адреса разом', () => {
  it('по умолчанию: подсказки 600 в минуту, пункты выдачи 300', () => {
    const b = sharedBudgets({})
    assert.deepEqual(b.cities, { limit: 600, windowMs: 60_000 })
    assert.deepEqual(b.pvz, { limit: 300, windowMs: 60_000 })
  })

  it('каждый — не больше четверти бюджета ключа на чтение (3000 в минуту на проде)', () => {
    const b = sharedBudgets({})
    assert.ok(b.cities.limit <= 3000 / 4 && b.pvz.limit <= 3000 / 4)
  })

  it('меняется окружением; мусор, ноль и минус — значение по умолчанию', () => {
    assert.equal(sharedBudgets({ [SHARED_ENV.cities]: '900', [SHARED_ENV.pvz]: ' 150 ' }).cities.limit, 900)
    assert.equal(sharedBudgets({ [SHARED_ENV.cities]: '900', [SHARED_ENV.pvz]: ' 150 ' }).pvz.limit, 150)
    for (const bad of ['', 'много', '0', '-5', '1.5', 'Infinity']) {
      assert.equal(sharedBudgets({ [SHARED_ENV.cities]: bad }).cities.limit, 600, JSON.stringify(bad))
    }
  })

  it('расчёт, статус заказа и заказ общим бюджетом не ограничиваются', () => {
    const b = sharedBudgets({}) as Record<string, unknown>
    assert.deepEqual(Object.keys(b).sort(), ['cities', 'leads', 'pvz'])
    for (const route of ['quote', 'status', 'order', 'pay']) assert.equal(b[route], undefined, route)
  })

  it('бот с 40 адресов по запросу в секунду: лимит адреса пропускает 1600 в минуту, общий — 600', () => {
    const c = clock()
    const perIp = new Limiter(BUDGETS, LIMIT_MAX, c.now)
    const shared = new Limiter(sharedBudgets({}), 16, c.now)
    let pastIp = 0
    let toAdmik = 0
    let refused: { retryAfter: number } | null = null
    // 60 секунд, каждую — по запросу с каждого из 40 адресов.
    for (let s = 0; s < 60; s++) {
      for (let i = 0; i < 40; i++) {
        if (!perIp.hit('cities', `203.0.113.${i + 1}`).ok) continue
        pastIp++
        const v = shared.hit('cities', SHARED_KEY)
        if (v.ok) toAdmik++
        else refused ??= v
      }
      c.go(1000)
    }
    assert.equal(pastIp, 1600)
    assert.equal(toAdmik, 600)
    // Отказ — со сроком до конца общего окна (600 набралось за 15 с — ждать 45).
    assert.equal(refused?.retryAfter, 45)
  })

  it('первый отказ общего окна помечен (в журнал — одна строка), следующие — нет', () => {
    const shared = new Limiter({ cities: { limit: 2, windowMs: 60_000 } }, 16, clock().now)
    shared.hit('cities', SHARED_KEY)
    shared.hit('cities', SHARED_KEY)
    assert.equal((shared.hit('cities', SHARED_KEY) as { first: boolean }).first, true)
    assert.equal((shared.hit('cities', SHARED_KEY) as { first: boolean }).first, false)
  })

  it('sharedLimiter(): один на процесс и отдельно от лимита по адресам', () => {
    assert.equal(sharedLimiter(), sharedLimiter())
    assert.notEqual(sharedLimiter(), limiter())
  })
})

describe('Общий потолок заявок «через менеджера» — на все адреса разом (ревью сдачи, Б-2)', () => {
  it('по умолчанию 20 в минуту: ботнет с сотен адресов не выберет бюджет записи ключа (300/мин) у заказов и оплаты', () => {
    assert.deepEqual(sharedBudgets({}).leads, { limit: 20, windowMs: 60_000 })
    assert.ok(sharedBudgets({}).leads.limit <= 300 / 10)
  })
  it('меняется окружением ADMIK_LEADS_PER_MIN; мусор — по умолчанию', () => {
    assert.equal(SHARED_ENV.leads, 'ADMIK_LEADS_PER_MIN')
    assert.equal(sharedBudgets({ ADMIK_LEADS_PER_MIN: '40' }).leads.limit, 40)
    assert.equal(sharedBudgets({ ADMIK_LEADS_PER_MIN: 'x' }).leads.limit, 20)
  })
  it('600 адресов по 5 заявок: лимит адреса пропускает все 3000, общий потолок — 20, остальным 429 со сроком', () => {
    const c = clock()
    const perIp = new Limiter(BUDGETS, LIMIT_MAX, c.now)
    const shared = new Limiter(sharedBudgets({}), 16, c.now)
    let toAdmik = 0
    let refused: { retryAfter: number } | null = null
    for (let i = 0; i < 600; i++) {
      for (let k = 0; k < 5; k++) {
        if (!perIp.hit('manager', `198.51.${Math.floor(i / 250)}.${i % 250}`).ok) continue
        const v = shared.hit('leads', SHARED_KEY)
        if (v.ok) toAdmik++
        else refused ??= v
      }
    }
    assert.equal(toAdmik, 20)
    assert.ok(refused && refused.retryAfter > 0 && refused.retryAfter <= 60)
  })
})
