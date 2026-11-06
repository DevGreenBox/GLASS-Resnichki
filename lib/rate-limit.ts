/**
 * Лимит частоты на ручках витрины `/api/*` — по IP покупателя, в памяти процесса.
 *
 * ЗАЧЕМ. Витрина ходит в админку с сервера под ОДНИМ ключом, и у ключа общий
 * лимит — 600 запросов в минуту на весь магазин (аудит D-01). IP покупателя
 * админка не видит и по нему считать не может. Без лимита на входе один бот
 * на 10 запросах в секунду за минуту выжигал ключ, и оформление вставало у
 * всех: админка отвечала 429 и на расчёт, и на заказ, и на оплату. Значит,
 * ограничивать надо здесь, у каждого посетителя — своё окно.
 *
 * ПОЧЕМУ В ПАМЯТИ. Процесс витрины один (systemd, standalone), общей памяти
 * ему хватает, Redis не нужен. После перезапуска счёт начинается заново — это
 * не беда: окна короткие.
 *
 * ПОЧЕМУ В РУЧКАХ, А НЕ В `proxy.ts`. Документация Next 16 (proxy.md, «Best
 * Practices») велит не полагаться в proxy на общие модули и глобальное
 * состояние: он рассчитан на запуск отдельно от кода страниц. Лимитер — это
 * и есть глобальное состояние, поэтому проверка стоит первой строкой каждой
 * ручки (`overLimit` в lib/admik), а таблица — одна на процесс, на
 * `globalThis` (`limiter`).
 *
 * IP — ПОСЛЕДНИЙ адрес `X-Forwarded-For` (`clientIp`), см. там.
 *
 * Импорты здесь только из Node: файл исполняет `node --test` без сборки.
 */

import { isIP } from 'node:net'

/** Бюджет: не больше `limit` запросов за `windowMs` с одного IP. */
export type Budget = { limit: number; windowMs: number }

const MINUTE = 60_000

/**
 * Бюджеты по ручкам. Ориентиры — из аудита (D-01): честный покупатель в них
 * не упирается, бот получает 429 через секунды.
 *
 * Подсказки и расчёт — чаще всего: каждая пауза в наборе города и каждый
 * щелчок по пункту выдачи — запрос. Статус заказа «заказ принят» и страница
 * заказа опрашивают с нарастающей паузой 2, 3, 5, 8, 13 с, потом раз в 30 с —
 * в первую минуту шесть запросов на вкладку, дальше два (lib/checkout-pay,
 * `pollStep`). Заказ и ссылка на оплату — по десять за 10 минут: покупателю
 * хватает с запасом на исправления и повторы, а бот не наберёт заказов с
 * резервом остатка. Подписка и заявки («Сотрудничество», заказ через
 * менеджера) — по пять за 10 минут: человек отправляет их один раз.
 */
export const BUDGETS = {
  cities: { limit: 40, windowMs: MINUTE },
  pvz: { limit: 20, windowMs: MINUTE },
  quote: { limit: 40, windowMs: MINUTE },
  status: { limit: 40, windowMs: MINUTE },
  order: { limit: 10, windowMs: 10 * MINUTE },
  pay: { limit: 10, windowMs: 10 * MINUTE },
  subscribe: { limit: 5, windowMs: 10 * MINUTE },
  collab: { limit: 5, windowMs: 10 * MINUTE },
  // Заявка «заказ через менеджера» (пачка 10г): лимит админки — общий на ключ
  // витрины, поток с одного адреса выжег бы его всем (docs/21 §6).
  manager: { limit: 5, windowMs: 10 * MINUTE },
} as const satisfies Record<string, Budget>

export type LimitRoute = keyof typeof BUDGETS

/**
 * Сколько окон (ручка × IP) держим одновременно. Окно — пара чисел и ключ,
 * около 200 байт; 10 000 окон — пара мегабайт. Больше бывает только при
 * наплыве с десятков тысяч адресов: тогда вытесняются самые старые окна.
 */
export const LIMIT_MAX_KEYS = 10_000

/* ─── IP покупателя ────────────────────────────────────────────────────── */

/**
 * IP без порта и скобок, если это вообще IP; иначе `null`.
 * `1.2.3.4:5678` → `1.2.3.4`, `[2001:db8::1]:443` → `2001:db8::1`.
 */
function bareIp(raw: string): string | null {
  let v = raw.trim()
  const bracket = v.match(/^\[([^\]]+)\](?::\d+)?$/)
  if (bracket) v = bracket[1]
  else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(v)) v = v.slice(0, v.lastIndexOf(':'))
  return isIP(v) ? v : null
}

/**
 * IPv6 → его сеть /64. Провайдер выдаёт абоненту сеть /64 целиком, и адрес
 * внутри неё меняется хоть на каждый запрос — считать по полному адресу
 * значит не считать вовсе. IPv4 внутри IPv6 (`::ffff:1.2.3.4`) — это IPv4.
 */
export function ipKey(ip: string): string {
  if (isIP(ip) !== 6) return ip
  const v = ip.toLowerCase().replace(/%.*$/, '')
  const mapped = v.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/)
  if (mapped) return mapped[1]
  // Хвост IPv4 (`64:ff9b::1.2.3.4`) занимает две группы.
  const groupsOf = (part: string): string[] =>
    part ? part.split(':').flatMap((g) => (g.includes('.') ? ['0', '0'] : [g])) : []
  const [head, tail] = v.split('::')
  const left = groupsOf(head)
  const right = tail === undefined ? [] : groupsOf(tail)
  const full = [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
  return `${full
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`
}

/**
 * IP покупателя из заголовков запроса — ПОСЛЕДНИЙ адрес `X-Forwarded-For`.
 *
 * Перед витриной стоит Caddy хоста. Его `reverse_proxy` по умолчанию входящий
 * `X-Forwarded-For` от недоверенного клиента отбрасывает и ставит адрес того,
 * кто к нему подключился; если когда-нибудь появятся `trusted_proxies`
 * (CDN впереди) — дописывает этот адрес в конец (документация Caddy,
 * reverse_proxy → «Defaults», options → `trusted_proxies`). В обоих случаях
 * последний адрес записал сам Caddy. Первый же — что угодно, что прислал
 * клиент: по нему бот менял бы «IP» на каждый запрос.
 *
 * Без прокси (запрос прямо на порт витрины) `X-Forwarded-For` ставит сам
 * Next: адрес сокета, если заголовка нет (`base-server`, `??=`).
 *
 * `X-Real-IP` не читаем: Caddy пропускает его от клиента как есть, если в
 * блоке сайта нет `header_up X-Real-IP {remote_host}`, — а есть ли он у
 * витрины, из кода не проверить. `X-Forwarded-For` надёжен без этого.
 *
 * Не IP — `unknown`: такие запросы делят одно окно на всех, и это честнее,
 * чем пропускать их без счёта.
 */
export function clientIp(headers: { get(name: string): string | null }): string {
  const last = (headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .at(-1)
  const ip = last ? bareIp(last) : null
  return ip ? ipKey(ip) : 'unknown'
}

/* ─── Окна ─────────────────────────────────────────────────────────────── */

/**
 * Ответ лимитера. `retryAfter` — через сколько секунд окно откроется снова
 * (для `Retry-After`); `first` — первый отказ в этом окне: его пишем в журнал,
 * остальные нет, иначе бот засыпал бы журнал так же, как ключ.
 */
export type Verdict = { ok: true } | { ok: false; retryAfter: number; first: boolean }

type Window = { until: number; count: number }

/**
 * Фиксированное окно на пару (ручка, IP), отсчёт — с первого запроса.
 *
 * Не скользящее: на стыке двух окон проходит до двух бюджетов подряд, но в
 * среднем — не больше бюджета, а этого и достаточно, чтобы ключ не выгорал.
 * Зато через сколько повторить, известно точно — это конец окна.
 */
export class Limiter {
  private readonly windows = new Map<string, Window>()
  // Поля — явно, без свойств-параметров конструктора: `node --test` снимает
  // только типы и такой синтаксис не исполняет.
  private readonly budgets: Readonly<Record<string, Budget>>
  private readonly max: number
  private readonly now: () => number

  constructor(budgets: Readonly<Record<string, Budget>> = BUDGETS, max = LIMIT_MAX_KEYS, now: () => number = Date.now) {
    this.budgets = budgets
    this.max = max
    this.now = now
  }

  /** Сколько окон в таблице — для тестов и журнала. */
  get size(): number {
    return this.windows.size
  }

  hit(route: string, ip: string): Verdict {
    const budget = this.budgets[route]
    if (!budget) return { ok: true }
    const t = this.now()
    const key = `${route} ${ip}`
    let w = this.windows.get(key)
    if (!w || w.until <= t) {
      // Новое окно встаёт в конец таблицы: в начале остаются самые старые.
      if (w) this.windows.delete(key)
      else if (this.windows.size >= this.max) this.evict(t)
      w = { until: t + budget.windowMs, count: 0 }
      this.windows.set(key, w)
    }
    w.count += 1
    if (w.count <= budget.limit) return { ok: true }
    return {
      ok: false,
      retryAfter: Math.max(1, Math.ceil((w.until - t) / 1000)),
      first: w.count === budget.limit + 1,
    }
  }

  /**
   * Место в таблице: сначала закрытые окна, потом — самые старые открытые.
   * Освобождаем десятую часть разом: иначе при полной таблице каждый новый
   * адрес обходил бы её целиком.
   */
  private evict(t: number): void {
    const target = this.max - Math.max(1, Math.floor(this.max / 10))
    for (const [key, w] of this.windows) {
      if (w.until <= t) this.windows.delete(key)
    }
    for (const key of this.windows.keys()) {
      if (this.windows.size <= target) break
      this.windows.delete(key)
    }
  }
}

/**
 * Лимитер процесса. На `globalThis`, а не в переменной модуля: каждая ручка —
 * отдельная точка входа сборки, и модуль мог бы оказаться у каждой свой.
 * Таблица же должна быть одна.
 */
const GLOBAL = Symbol.for('glass.rate-limit')

export function limiter(): Limiter {
  const g = globalThis as { [GLOBAL]?: Limiter }
  return (g[GLOBAL] ??= new Limiter())
}

/* ─── Общий бюджет справочников СДЭК ───────────────────────────────────── */

/**
 * Общий — на все адреса разом — бюджет витрины на подсказки городов и пункты
 * выдачи: сколько обращений к админке в минуту витрина на них тратит.
 *
 * ЗАЧЕМ. Лимит по IP не спасает от бота с десятков адресов: каждый адрес
 * укладывается в свои 40 в минуту, а вместе они выбирают весь бюджет чтения
 * ключа витрины в админке — и 429 получают расчёт и статус заказа у всех
 * покупателей (3-load.md, L4b: 40 адресов по запросу в секунду). Подсказки и
 * пункты — путь некритичный: при исчерпании общего бюджета отказывают они
 * (429 `rate` с `Retry-After`), а расчёт, заказ и статус общим бюджетом не
 * ограничиваются и остаются при своём бюджете ключа.
 *
 * СЧИТАЮТСЯ только настоящие обращения к админке — промахи кэша (проверка — в
 * загрузчике кэша, `overShared` в lib/admik): ответ из кэша и ожидание чужой
 * загрузки ключа не тратят, и покупатель с «Москвой» из кэша подсказку
 * получает, даже когда бот выбрал бюджет.
 *
 * СКОЛЬКО. По умолчанию 600 подсказок и 300 запросов пунктов в минуту — по
 * 20 % и 10 % бюджета чтения ключа на проде (3000 в минуту). Окно
 * фиксированное, как у лимита по адресам: на стыке двух окон проходит до двух
 * бюджетов подряд — 1800 из 3000, и расчёту со статусом остаётся больше
 * трети. Поднимая бюджет ключа в админке, можно поднять и эти — окружением
 * (`SHARED_ENV`); сумму держать не выше трети бюджета ключа.
 *
 * ЗАЯВКИ «через менеджера» (`leads`, ревью сдачи, Б-2) — тот же приём для
 * записи: лимит по адресу у них 5 за 10 минут, а бюджет ЗАПИСИ ключа в админке
 * (300 в минуту) общий с заказами и выдачей ссылок на оплату — около 600
 * адресов выбрали бы его, и встало бы оформление у всех. Общий потолок —
 * 20 заявок в минуту со всех адресов (`ADMIK_LEADS_PER_MIN`): больше живых
 * заявок в минуту у магазина не бывает, а сверх него отказывают заявки
 * (429 «повторите через …» и контакты), а не заказы.
 */
export const SHARED_DEFAULTS = { cities: 600, pvz: 300, leads: 20 } as const

export type SharedRoute = keyof typeof SHARED_DEFAULTS

/** Переменные окружения общего бюджета, в минуту: целое ≥ 1, иначе — по умолчанию. */
export const SHARED_ENV: Readonly<Record<SharedRoute, string>> = {
  cities: 'ADMIK_CITIES_PER_MIN',
  pvz: 'ADMIK_PVZ_PER_MIN',
  leads: 'ADMIK_LEADS_PER_MIN',
}

/** Окно общего бюджета — одно на ручку; адрес в ключе — эта звёздочка. */
export const SHARED_KEY = '*'

export function sharedBudgets(
  env: Readonly<Record<string, string | undefined>> = process.env,
): Record<SharedRoute, Budget> {
  const perMin = (route: SharedRoute): number => {
    const raw = env[SHARED_ENV[route]]?.trim() ?? ''
    const n = Number(raw)
    return /^\d+$/.test(raw) && Number.isSafeInteger(n) && n >= 1 ? n : SHARED_DEFAULTS[route]
  }
  return {
    cities: { limit: perMin('cities'), windowMs: MINUTE },
    pvz: { limit: perMin('pvz'), windowMs: MINUTE },
    leads: { limit: perMin('leads'), windowMs: MINUTE },
  }
}

const SHARED = Symbol.for('glass.rate-limit.shared')

/** Лимитер общего бюджета процесса — отдельно от лимита по адресам. Окружение читается при первом вызове. */
export function sharedLimiter(): Limiter {
  const g = globalThis as { [SHARED]?: Limiter }
  return (g[SHARED] ??= new Limiter(sharedBudgets(), 16))
}
