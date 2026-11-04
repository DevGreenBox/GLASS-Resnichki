/**
 * Онлайн-оплата на витрине: правила без React и без сети — что значит признак
 * возврата из эквайринга, как читать отказы админки, куда просить ссылку и
 * что писать покупателю на «заказ принят» и на странице заказа. Правило
 * проверяется тестом (`checkout-pay.test.ts`), а не глазами.
 *
 * Импорты здесь только типовые: файл исполняет `node --test` без сборки, и
 * его же берут браузерные компоненты и серверные ручки.
 */

import type { ApiErrorCode, CountryProviders, PaymentProviders } from './checkout'

/* ─── Признак в адресе ─────────────────────────────────────────────────── */

/**
 * `payment=` в адресе заказа или «заказ принят» (docs/21 §4 админки):
 *   • `failed` — Т-Банк вернул по FailURL: банк отказал или покупатель
 *     отменил на форме банка;
 *   • `return` — Продамус, кнопка «Вернуться в магазин»: покупатель ушёл со
 *     страницы оплаты. Отказа банка не было, оплата могла и пройти —
 *     уведомление приходит с задержкой. Тревога здесь ложная;
 *   • `error` — ставит сама витрина: заказ создан, а ссылку на оплату админка
 *     не выдала. Банка покупатель не видел.
 * Нет признака или чужой — решает статус заказа.
 */
export type PaymentFlag = 'failed' | 'return' | 'error' | null

export function paymentFlag(raw: string | null | undefined): PaymentFlag {
  return raw === 'failed' || raw === 'return' || raw === 'error' ? raw : null
}

/* ─── «Сменить способ можно через N мин» ───────────────────────────────── */

/**
 * `Retry-After` из ответа админки, в секундах. Админка шлёт число, но по
 * стандарту там бывает и дата — понимаем обе формы. Срока нет, он в прошлом
 * или ноль — `null`: ждать нечего, и это обычный конфликт.
 */
export function retryAfterSeconds(header: string | null | undefined, now = Date.now()): number | null {
  const v = header?.trim()
  if (!v) return null
  if (/^-?\d+$/.test(v)) {
    const sec = Number(v)
    return sec > 0 ? sec : null
  }
  const at = Date.parse(v)
  if (Number.isNaN(at)) return null
  const sec = Math.ceil((at - now) / 1000)
  return sec > 0 ? sec : null
}

/** Секунды → минуты для покупателя: вверх и не меньше одной, как считает админка. */
export function waitMinutes(sec: number): number {
  return Math.max(1, Math.ceil(sec / 60))
}

/** Срок не назван — «около часа»: столько живёт ссылка Продамуса. */
const BUSY_DEFAULT_MIN = 60

/* ─── Отказ в заказе ───────────────────────────────────────────────────── */

/**
 * Отказ админки в заказе (422) → код, который витрина переводит сама.
 *
 * Админка отвечает на все такие отказы одним кодом `unprocessable`, а причину
 * пишет только словами, по-русски (docs/21 §2). Витрина говорит ещё
 * по-английски и по-арабски, поэтому причину узнаём по тексту и называем
 * своими словами. Если админка однажды начнёт отдавать машинный код причины
 * (`nothing_to_pay`, `payments_disabled`, …), он главнее текста.
 *
 * Порядок проверок важен: «Сумма заказа меньше минимальной для этого
 * промокода» — про промокод, а не про нулевой итог, а «Недостаточно единиц
 * товара для этого промокода» — тоже про промокод, а не про позицию.
 * Незнакомая причина — общий отказ (`invalid`).
 */
export function orderRefusal(detail: { code?: string; message?: string } | undefined): ApiErrorCode {
  const code = detail?.code ?? ''
  const text = detail?.message ?? ''
  if (code === 'nothing_to_pay' || /онлайн нечего/i.test(text)) return 'nothing-to-pay'
  if (code === 'payments_disabled' || /онлайн-оплата недоступна|платежей отключ/i.test(text)) return 'payments-off'
  if (code === 'invalid_promo' || /промокод/i.test(text)) return 'promo'
  if (code === 'delivery_unavailable' || code === 'delivery_calc_failed' || /доставк/i.test(text)) return 'no-delivery'
  if (code === 'invalid_item' || /товар|позиция недоступна/i.test(text)) return 'unavailable'
  return 'invalid'
}

/* ─── Способы по стране покупателя ─────────────────────────────────────── */

/**
 * Страна покупателя для админки: код ISO из двух букв, прописными. Не код —
 * страны нет: админка на такой ответила бы 400, а без страны отдаёт правило
 * «остальных стран» (`*`).
 */
export function paymentCountry(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const code = raw.trim().toUpperCase()
  return /^[A-Z]{2}$/.test(code) ? code : undefined
}

/**
 * Список способов и страна для выдачи ссылки — одной парой (docs/21 §4
 * админки): способ из списка России, запрошенный без страны, админка
 * проверит по правилу `*` и откажет 422. Поэтому страна уходит в
 * `/payments/init` только та, по которой взят список. Для страны списка нет
 * (страна заказа не сохранилась в браузере, страна выпала из оформления на
 * сайте) — список «остальных стран», и страна не уходит вовсе.
 */
export function providersFor(
  all: CountryProviders,
  country: string | null | undefined,
): { providers: PaymentProviders; country?: string } {
  const code = paymentCountry(country)
  if (code && Object.prototype.hasOwnProperty.call(all.byCountry, code)) {
    return { providers: all.byCountry[code], country: code }
  }
  return { providers: all.rest }
}

/**
 * Какой способ отмечен. Выбор покупателя держится, пока страна его
 * предлагает; сменил страну, и способа у неё нет (Т-Банк — только России) —
 * отмечен способ страны по умолчанию, а не пропавшая радиокнопка.
 */
export function pickProvider(list: PaymentProviders, picked: string): string {
  if (picked && list.providers.includes(picked)) return picked
  if (list.default && list.providers.includes(list.default)) return list.default
  return list.providers[0] ?? ''
}

/* ─── Ссылка на оплату ─────────────────────────────────────────────────── */

/**
 * Запрос ссылки в админку — всегда общая ручка `/payments/init`.
 *
 * Старую `/payments/tbank/init` витрина больше не зовёт (аудит B-10): раньше
 * она шла туда, когда список способов не прочитан (холодный кэш, админка
 * задумалась дольше 2,5 с), и покупатель магазина с Продамусом по умолчанию
 * молча попадал в Т-Банк. Без `provider` админка сама берёт способ, которым
 * заказ уже начинали оплачивать, иначе способ магазина по умолчанию.
 *
 * `country` — та же страна, по которой витрина взяла список способов
 * (`providersFor`). Без неё админка проверяет способ по правилу `*`.
 */
export function paymentInitRequest(
  base: Record<string, string>,
  provider?: string,
  country?: string,
): { path: '/payments/init'; body: Record<string, string> } {
  return {
    path: '/payments/init',
    body: { ...base, ...(provider ? { provider } : {}), ...(country ? { country } : {}) },
  }
}

/** Что сказать у кнопки «Оплатить», когда ссылку не выдали. */
export type PayFailure =
  /** По заказу открыта ссылка Продамуса: другим способом — только через `minutes`. */
  | { kind: 'busy'; minutes: number }
  /** Заказ уже оплачен, закрыт, изменился или оплата идёт прямо сейчас. */
  | { kind: 'conflict' }
  /** Этим способом не вышло, а рядом есть другой. */
  | { kind: 'method' }
  | { kind: 'pay' }

/**
 * Ответ ручки витрины `POST /api/orders/:number/pay` → что сказать.
 * `busy` важнее всего: в этот момент нельзя подталкивать к другому способу —
 * оплата по прежней ссылке ещё может пройти, и вторая стала бы двойной.
 */
export function payFailure(status: number, payload: unknown, canChoose: boolean): PayFailure {
  const p = (typeof payload === 'object' && payload !== null ? payload : {}) as {
    error?: unknown
    retryAfter?: unknown
  }
  if (p.error === 'busy') {
    const sec = typeof p.retryAfter === 'number' && p.retryAfter > 0 ? p.retryAfter : null
    return { kind: 'busy', minutes: sec ? waitMinutes(sec) : BUSY_DEFAULT_MIN }
  }
  if (status === 409 || p.error === 'conflict') return { kind: 'conflict' }
  if (canChoose && p.error === 'invalid') return { kind: 'method' }
  return { kind: 'pay' }
}

/* ─── «Заказ принят» ───────────────────────────────────────────────────── */

/**
 * Что писать на «заказ принят» и перечитывать ли заказ.
 *
 * `paymentProvider` — кем заказ начинали оплачивать. Админка ставит его, когда
 * выдаёт ссылку, поэтому `null` значит: ссылки не было, покупатель в банке не
 * был. Тогда «ждём подтверждения от банка» — неправда (аудит B-04): сразу
 * «не удалось открыть оплату» и повтор. `undefined` — админка поля не отдаёт
 * (старее выбора способа), и судить по нему нельзя.
 *
 * `none` — онлайн-оплаты у страны покупателя нет (пустой список админки):
 * «попробуйте ещё раз» вело бы в тупик, повторять нечем. Тогда честно —
 * «заказ сохранён, магазин свяжется с вами». Пришедшие деньги важнее.
 */
export function donePayView(args: {
  paymentStatus: string
  paymentProvider?: string | null
  flag: PaymentFlag
  polls: number
  max: number
  none?: boolean
}): { text: 'paid' | 'failed' | 'notOpened' | 'pending' | 'pendingLong' | 'unavailable'; poll: boolean } {
  const { paymentStatus: status } = args
  if (status === 'paid') return { text: 'paid', poll: false }
  const waitBank = args.polls < args.max
  // Деньги уже у банка: подтверждение в пути, что бы ни случилось со ссылкой.
  if (status === 'authorized') return waitBank ? { text: 'pending', poll: true } : { text: 'pendingLong', poll: false }
  if (args.none) return { text: 'unavailable', poll: false }
  if (status === 'failed') return { text: 'failed', poll: false }
  if (args.flag === 'error' || args.paymentProvider === null) return { text: 'notOpened', poll: false }
  if (status === 'pending' && waitBank) return { text: 'pending', poll: true }
  return { text: 'pendingLong', poll: false }
}

/* ─── Страница заказа ──────────────────────────────────────────────────── */

/**
 * Что писать над кнопкой «Оплатить» на странице заказа.
 *
 * `alert` — сказать вслух сразу: банк только что отказал. `lock` — платить
 * тем же способом, без выбора: покупатель вернулся со страницы Продамуса, и
 * его ссылка ещё может быть оплачена — смена способа обернулась бы двойной
 * оплатой (аудит B-06; админка в это время другой способ и не выдаст).
 * `poll` — перечитать заказ несколько раз: уведомление об оплате могло
 * задержаться, и «статус обновится сам» должно сбыться на экране.
 *
 * `none` — онлайн-оплаты у страны покупателя нет: кнопки «Оплатить» не будет,
 * и над её местом — «заказ сохранён, магазин свяжется с вами» (docs/21 §4).
 */
export function orderPayNote(args: {
  paymentStatus: string
  paymentProvider?: string | null
  flag: PaymentFlag
  none?: boolean
}): { text: 'failed' | 'returned' | 'unpaid' | 'unavailable'; alert: boolean; lock: boolean; poll: boolean } {
  if (args.none) return { text: 'unavailable', alert: false, lock: false, poll: false }
  if (args.flag === 'failed' || args.paymentStatus === 'failed') {
    return { text: 'failed', alert: args.flag === 'failed', lock: false, poll: false }
  }
  if (args.flag === 'return') {
    return { text: 'returned', alert: false, lock: Boolean(args.paymentProvider), poll: true }
  }
  return { text: args.paymentProvider ? 'returned' : 'unpaid', alert: false, lock: false, poll: false }
}

/* ─── Ключ идемпотентности ─────────────────────────────────────────────── */

type CryptoLike = {
  randomUUID?: () => string
  getRandomValues?: <T extends ArrayBufferView | null>(array: T) => T
}

/**
 * Ключ заказа (`Idempotency-Key`). `crypto.randomUUID` есть не везде: его нет
 * в Safari до 15.4, в старых WebView и на странице, открытой не по https, — и
 * вызов без проверки ронял оформление целиком (аудит B-15). Тогда UUID v4
 * собирается из `getRandomValues`, а без него — из `Math.random`: ключу нужна
 * только неповторимость, не криптостойкость.
 */
export function newIdempotencyKey(c: CryptoLike | null | undefined = globalThis.crypto): string {
  if (typeof c?.randomUUID === 'function') return c.randomUUID()
  const bytes = new Uint8Array(16)
  if (typeof c?.getRandomValues === 'function') c.getRandomValues(bytes)
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
