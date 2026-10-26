/**
 * Контракт между браузером витрины и её собственными ручками `/api/*`.
 *
 * Зачем отдельный файл: ключ Storefront API админки и её адрес не должны
 * попадать в браузерный бандл, поэтому в браузер нельзя тянуть `lib/admik.ts`.
 * Типы и проверки полей нужны обеим сторонам — они живут здесь, а секреты и
 * сетевой код остаются там.
 *
 * Суммы здесь — числа в рублях (базовой валюте прайса). Админка отдаёт их
 * строками NUMERIC(14,2), чтобы не терять точность; в числа их переводит прокси
 * витрины — один раз, на границе, а не в каждом компоненте.
 */

import type { Locale } from './i18n'

/**
 * Способ доставки, который витрина умеет оформить.
 *
 * У админки типов три — `courier`, `pvz`, `pickup`. Самовывоза у бренда нет
 * (нет адреса, куда приехать), поэтому в выборе покупателя его тоже нет.
 */
export type DeliveryType = 'courier' | 'pvz'

/** Позиция корзины так, как её видит витрина: артикул и slug, без цены. */
export type CheckoutItem = { slug: string; sku: string; qty: number }

/**
 * Выбор доставки. Цены здесь нет намеренно (anti-tamper, docs/21 §0):
 * стоимость считает сервер по каталогу и тарифам СДЭК.
 */
export type DeliveryChoice = {
  type: DeliveryType
  city?: string
  /** Код города СДЭК из автокомплита: по нему расчёт точнее, чем по имени. */
  cityCode?: number
  address?: string
  pvzCode?: string
}

export type QuoteRequest = {
  items: CheckoutItem[]
  promoCode?: string
  delivery?: DeliveryChoice
}

export type QuoteLine = {
  name: string
  sku: string
  qty: number
  unitPrice: number
  lineTotal: number
  /** Подарок по промокоду: цена ноль, и это не дыра в данных. */
  isGift: boolean
}

export type Quote = {
  itemsTotal: number
  discountTotal: number
  deliveryTotal: number
  grandTotal: number
  /** Валюта расчёта — та, в которой магазин принимает оплату. */
  currency: string
  lines: QuoteLine[]
  promo: { applied: boolean; code: string | null; reason: string | null; discount: number }
  /**
   * `available: false` — расчёт доставки был нужен и не удался. Стоимости в
   * `deliveryTotal` верить нельзя, и оформление сервер всё равно не пропустит.
   */
  delivery: { free: boolean; cost: number; available: boolean }
  /** Все позиции в наличии — можно оформлять. */
  fulfillable: boolean
  issues: { index: number; code: string }[]
}

export type Customer = { name: string; email: string; phone: string }

export type OrderRequest = {
  items: CheckoutItem[]
  customer: Customer
  delivery: DeliveryChoice
  promoCode?: string
  comment?: string
  /** Язык витрины: от него зависит адрес, куда вернёт эквайринг. */
  lang: Locale
}

export type OrderCreated = {
  number: string
  status: string
  paymentStatus: string
  grandTotal: number
  currency: string
  /** Ключ к странице статуса заказа. Хранится у покупателя, не у нас. */
  accessToken: string
  /** Появляется, когда магазин переключён на онлайн-оплату. */
  paymentUrl?: string
}

export type OrderState = {
  number: string
  /** Коды статусов — для решений (показывать ли «Оплатить»), подписи — для глаз. */
  status: string
  paymentStatus: string
  /** Готовые подписи статусов приходят из админки — она источник правды. */
  statusLabel: string
  paymentStatusLabel: string
  deliveryStatusLabel: string
  itemsTotal: number
  discountTotal: number
  deliveryTotal: number
  grandTotal: number
  currency: string
  promoCode: string | null
  paymentMethod: string
  delivery: { type: string; city: string | null; track: string | null }
  items: QuoteLine[]
  createdAt: string
}

export type CdekCity = { code: number; name: string; region: string | null }
export type CdekPvz = { code: string; name: string; address: string; workTime: string | null }

/**
 * Код ошибки, который витрина переводит в человеческую строку.
 *
 * Сообщения самой админки сюда не попадают: они по-русски, а витрина говорит
 * ещё по-английски и по-арабски. Код — то, что переводится; текст — наш.
 */
export type ApiErrorCode =
  /** Адрес или ключ админки не заданы: оформление не подключено. */
  | 'not-configured'
  /** Витрина отправила чепуху — это наша ошибка, не покупателя. */
  | 'bad-request'
  /** Не прошла проверка на стороне админки (поле, позиция). */
  | 'invalid'
  /** Промокод не подошёл. */
  | 'promo'
  /** Не хватило остатка. */
  | 'no-stock'
  /** Позиции витрины нет в каталоге админки. */
  | 'unavailable'
  | 'not-found'
  /** Заказ уже оплачен или оплата по нему идёт прямо сейчас — новой ссылки не будет. */
  | 'conflict'
  /** Админка не ответила: сеть, таймаут, 5xx. */
  | 'upstream'

export type ApiError = {
  error: ApiErrorCode
  /** Slug-и позиций, из-за которых отказ (для 'unavailable' и 'no-stock'). */
  slugs?: string[]
}

export function isApiError(v: unknown): v is ApiError {
  return typeof v === 'object' && v !== null && typeof (v as ApiError).error === 'string'
}

/* ─── Проверки полей ───────────────────────────────────────────────────────
   Одни и те же на границе доверия и в браузере: проверка в браузере — это
   подсказка покупателю, проверка на сервере — защита. Расходиться они не
   должны, иначе форма пропускает то, что потом отвергает сервер. */

export function validName(v: string): boolean {
  return v.trim().length >= 2 && v.trim().length <= 200
}

/** Грубо, как в подписке на письма: точную правильность знает только письмо. */
export function validEmail(v: string): boolean {
  const s = v.trim()
  return s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)
}

/**
 * Телефон. Считаем цифры, а не сверяем маску: витрина мультирегиональная, и
 * формат номера в Казахстане, ОАЭ и Испании разный. Десять цифр — нижняя
 * граница, при которой до покупателя ещё можно дозвониться.
 */
export function validPhone(v: string): boolean {
  const digits = v.replace(/\D/g, '')
  return digits.length >= 10 && digits.length <= 15
}

/* ─── Оплата ───────────────────────────────────────────────────────────── */

/**
 * Можно ли предложить покупателю «Оплатить».
 *
 * Зеркало `isOrderPayable` админки плюс способ оплаты: заказ «при получении»
 * онлайн не оплачивают. `authorized` — деньги уже у банка (одностадийная оплата
 * проходит его за секунды), вторая ссылка там не нужна. Решает всё равно
 * админка: витрина лишь не показывает кнопку, которая заведомо откажет.
 */
export function isPayable(order: Pick<OrderState, 'status' | 'paymentStatus' | 'paymentMethod'>): boolean {
  if (order.paymentMethod !== 'card' && order.paymentMethod !== 'sbp') return false
  if (order.status === 'cancelled' || order.status === 'refunded') return false
  return order.paymentStatus === 'pending' || order.paymentStatus === 'failed'
}
