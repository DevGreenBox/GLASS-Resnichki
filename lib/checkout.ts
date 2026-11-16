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
import type { PromoKind, PromoReason } from './checkout-pay'
import type { CancelReason, LatePayment, PointType } from './order-facts'
import type { ForeignTotals, OrderPayment } from './pay-options'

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

/** Почему доставку не посчитали (`delivery.reason` расчёта, пачка 16). */
export type DeliveryReason = 'package_limit' | 'upstream'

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
  /**
   * `kind` — вид принятого кода (`promoKindOf`), и когда эффекта нет
   * (`applied: false`, `reason: null`); `null` — не принят или админка вида не
   * назвала; поля нет — расчёт собран до 04.11 (аудит A-08 Б).
   */
  promo: { applied: boolean; code: string | null; reason: string | null; discount: number; kind?: PromoKind | null }
  /**
   * `available: false` — расчёт доставки был нужен и не удался. Стоимости в
   * `deliveryTotal` верить нельзя, и оформление сервер всё равно не пропустит.
   */
  /**
   * `calculated` — стоимость посчитана по выбранному назначению (docs/21 §2,
   * с 05.11.2026): `false` — не считали (город не выбран, модуль СДЭК выключен,
   * расчёт упал), и `cost: 0` тогда не «бесплатно»; поля нет — админка старее.
   */
  /**
   * `reason` — почему не посчитана (`available: false`, пачка 16, договор с
   * админкой): `package_limit` — заказ не проходит по весу или размеру одной
   * посылки СДЭК, `upstream` — другой сбой СДЭК; поля нет — админка старее.
   */
  delivery: { free: boolean; cost: number; available: boolean; calculated?: boolean; reason?: DeliveryReason }
  /** Все позиции в наличии — можно оформлять. */
  fulfillable: boolean
  /**
   * `available` — у `out_of_stock` (пачка 10б админки, Н5): сколько этого
   * товара или варианта можно заказать всего; поля нет — остаток не назван
   * (`stockLeft`, lib/checkout-items).
   */
  issues: { index: number; code: string; available?: number }[]
  /**
   * Итог в валюте иностранных вариантов оплаты (пачка 11, `totals.foreign`
   * админки): `{ USD: { amount, rate } }` — только включённые варианты с
   * известным курсом. Нет поля — иностранных вариантов нет или админка старее.
   */
  foreign?: ForeignTotals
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
  /**
   * Страна покупателя (ISO). Ручка заказа принимает только страны, где заказ
   * оформляется на сайте (`servedOnline`). Уходит и в заказ админки (`country`
   * в `POST /orders`), и в выдачу ссылки на оплату (`country` в
   * `/payments/init`): по ней админка решает, каким способом платить.
   */
  country: string
  /**
   * Способ онлайн-оплаты, который выбрал покупатель (`tbank`, `prodamus`).
   * Уходит, только когда выбор был: при одном способе или без списка решает
   * админка — её способ по умолчанию.
   */
  paymentProvider?: string
  /**
   * Вариант оплаты, который выбрала покупательница (пачка 11: `card_rub`,
   * `card_usd`, `card_eur`). Уходит, только когда был выбор с иностранным
   * вариантом; в `/payments/init` — полем `option`, провайдера решает админка.
   */
  paymentOption?: string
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
  /**
   * Онлайн-оплата, а ссылку админка не выдала: заказ создан, банка покупатель
   * не видел. «Заказ принят» тогда сразу говорит «не удалось открыть оплату»,
   * а не «ждём подтверждения от банка» (аудит B-04).
   */
  paymentError?: true
}

/**
 * Коды статусов заказа, оплаты и доставки — те же, что у админки
 * (`lib/orders/types.ts`). По ним витрина пишет статус на языке покупателя
 * (`checkout.status.codes` в lib/content, `statusText` в lib/checkout-pay).
 */
export const ORDER_STATUSES = [
  'new',
  'awaiting_payment',
  'paid',
  'packed',
  'shipped',
  'delivered',
  'completed',
  'cancelled',
  'refunded',
] as const
export const PAYMENT_STATUSES = ['pending', 'authorized', 'paid', 'failed', 'refunded'] as const
export const DELIVERY_STATUSES = ['pending', 'registered', 'in_transit', 'delivered', 'returned', 'cancelled'] as const

/** Слова для кодов статусов на одном языке витрины. */
export type StatusNames = {
  order: Record<(typeof ORDER_STATUSES)[number], string>
  payment: Record<(typeof PAYMENT_STATUSES)[number], string>
  delivery: Record<(typeof DELIVERY_STATUSES)[number], string>
}

export type OrderState = {
  number: string
  /** Коды статусов — для решений (показывать ли «Оплатить») и для подписи на языке витрины. */
  status: string
  paymentStatus: string
  /** Пустая строка — админка код не отдала. */
  deliveryStatus: string
  /**
   * Подписи статусов из админки — только по-русски. Витрина пишет статус по
   * коду сама, на языке покупателя; подпись админки — запасная, для кода,
   * которого витрина ещё не знает (аудит B-08).
   */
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
  /**
   * Кем заказ начинали оплачивать (`tbank`, `prodamus`); `null` — оплату ещё
   * не начинали. Необязательно: админка до выбора способа поля не отдаёт.
   */
  paymentProvider?: string | null
  /**
   * Доставка. `track` — номер накладной СДЭК, как только СДЭК его присвоит
   * (с 10в). С пачки 10б (С-4) — способ подписью админки (`typeLabel`, только
   * по-русски), адрес, код пункта выдачи и его тип; полей нет — админка старее.
   */
  delivery: {
    type: string
    city: string | null
    track: string | null
    typeLabel?: string
    address?: string | null
    pvzCode?: string | null
    pointType?: PointType | null
    /**
     * Доставка по договорённости с менеджером (ручной заказ без СДЭК; админка
     * 10в2 — `delivery.arranged`): не «Курьер СДЭК» и без обещания трека.
     * Поля нет — админка старее, как раньше.
     */
    arranged?: boolean
  }
  items: QuoteLine[]
  createdAt: string
  /**
   * Деньги пришли за уже закрытый заказ (пачка 10а, docs/21 §2): вернём,
   * вернули или учли в новом заказе. Правила — lib/order-facts.
   */
  latePayment?: LatePayment | null
  /** Деньги пришли, но не сошлись и ждут решения магазина: «на проверке», без «Оплатить». */
  paymentUnderReview?: boolean
  /** Почему отменён: автоотмена без оплаты, магазин, `null` — неизвестно; поля нет — админка старее 10а. */
  cancelReason?: CancelReason | null
  /** Страна заказа, код ISO; `null` — не записана; поля нет — админка старее (`orderCountryOf`). */
  country?: string | null
  /**
   * Оплата не в рублях (пачка 11): валюта, сумма в ней и курс, если админка
   * его отдала. Нет поля — платили (или будут платить) в рублях.
   */
  payment?: OrderPayment
}

/**
 * Город подсказки СДЭК. `district` — район или подрегион (с 04.11.2026,
 * docs/21 §3): различает одноимённые посёлки одного региона; нет — `null`.
 */
export type CdekCity = { code: number; name: string; region: string | null; district: string | null }
/**
 * Пункт выдачи СДЭК. `kind` — пункт с сотрудником или постамат (у админки
 * `type: PVZ | POSTAMAT`); `null` — админка тип не назвала. `metro` —
 * ближайшая станция метро по СДЭК («Братиславская, выход №5», с 04.11.2026);
 * нет — `null`.
 */
export type CdekPvz = {
  code: string
  name: string
  address: string
  workTime: string | null
  kind: 'pvz' | 'postamat' | null
  metro: string | null
}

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
  /** Город не выбран из подсказки: без кода СДЭК заказ некуда отгрузить. */
  | 'no-city'
  /** Доставка до пункта выдачи, а пункт не выбран. */
  | 'no-pvz'
  /** В эту страну заказ на сайте не оформляется — только через менеджера. */
  | 'country'
  /** Промокод не подошёл. */
  | 'promo'
  /** Итог заказа 0, а оплата онлайн: платить нечего, заказ не создан. */
  | 'nothing-to-pay'
  /** Приём онлайн-платежей выключен в админке. */
  | 'payments-off'
  /** Админка не смогла посчитать доставку при создании заказа. */
  | 'no-delivery'
  /** Не хватило остатка. */
  | 'no-stock'
  /** Позиции витрины нет в каталоге админки. */
  | 'unavailable'
  | 'not-found'
  /** Заказ уже оплачен или оплата по нему идёт прямо сейчас — новой ссылки не будет. */
  | 'conflict'
  /**
   * По заказу открыта ссылка Продамуса: другим способом оплатить пока нельзя,
   * через сколько можно — `retryAfter`. Прежним способом — можно.
   */
  | 'busy'
  /**
   * Вариант оплаты (пачка 11: в долларах, в евро) сейчас недоступен: выключен
   * в админке или курса нет (`422 option_unavailable`). Заказ сохранён —
   * можно выбрать другой вариант.
   */
  | 'option'
  /**
   * Слишком много запросов (429): лимит витрины по IP покупателя или общий
   * лимит ключа витрины в админке. Не «магазин не ответил», а «повторите
   * через `retryAfter` с» (аудит D-01, D-02).
   */
  | 'rate'
  /** Админка не ответила: сеть, таймаут, 5xx. */
  | 'upstream'

export type ApiError = {
  error: ApiErrorCode
  /** Slug-и позиций, из-за которых отказ (для 'unavailable' и 'no-stock'). */
  slugs?: string[]
  /** Для 'busy': через сколько секунд можно сменить способ оплаты; для 'rate' — повторить запрос. */
  retryAfter?: number
  /** Для 'promo': почему промокод не принят, если админка назвала причину. */
  promoReason?: PromoReason
  /**
   * Для 'invalid': какое поле формы не приняла админка — оформление подсвечивает
   * его, а не пишет общее «проверьте поля» (аудит A-20). Пока это только почта.
   */
  field?: 'email'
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

/**
 * Почта — тем же правилом, что у админки (аудит A-20): её схема заказа —
 * `z.string().trim().email()` zod 4.4.3, а это регулярное выражение
 * `regexes.email` из `zod/v4/core/regexes.js` один в один. Только латиница,
 * без точки в начале и двух точек подряд, домен верхнего уровня — от двух
 * букв. Раньше витрина проверяла грубо и пропускала «имя@почта.рф», а админка
 * отвечала 400, и покупатель читал общий отказ «проверьте контакты и адрес».
 * Обновится zod в админке — сверить выражение снова.
 */
const EMAIL = /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-\.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/

export function validEmail(v: string): boolean {
  const s = v.trim()
  return s.length <= 254 && EMAIL.test(s)
}

/**
 * Что не так с почтой — для текста под полем. `latin` — по виду адрес
 * («имя@почта.рф», «anna@mail.ру»), но не латиницей: «проверьте собаку и
 * точку» тут не помогло бы, а помогает «латиницей». `format` — всё прочее.
 * `null` — адрес подходит.
 */
export function emailProblem(v: string): 'latin' | 'format' | null {
  if (validEmail(v)) return null
  const s = v.trim()
  return /[^ -~]/.test(s) && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) ? 'latin' : 'format'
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
 * Способы онлайн-оплаты, которые предлагает магазин: коды провайдеров в
 * порядке показа и тот, что отмечен заранее. Пустой список — админка списка не
 * дала (модуль выключен, админка старее выбора, не ответила): тогда выбора нет,
 * и способ решает сама админка.
 *
 * `none` — другое дело: админка ответила, и ответила пустым списком. Онлайн-
 * оплаты у покупателя этой страны нет (docs/21 §4 админки), ссылку она не
 * выдаст никаким способом, и предлагать «Оплатить» значит вести в тупик.
 */
export type PaymentProviders = { providers: string[]; default: string | null; none?: true }

export const NO_PROVIDERS: PaymentProviders = { providers: [], default: null }

/** Ответ админки «онлайн-оплаты у этой страны нет» — пустой список, а не сбой. */
export const NO_ONLINE: PaymentProviders = { providers: [], default: null, none: true }

/**
 * Списки способов по стране покупателя (docs/35 §5-тер админки: России —
 * Т-Банк, остальным — Продамус). `byCountry` — для стран, где заказ
 * оформляется на сайте; `rest` — без страны, по правилу «остальных стран»
 * (`*`): для заказа, у которого страна в браузере не сохранилась.
 */
export type CountryProviders = { byCountry: Record<string, PaymentProviders>; rest: PaymentProviders }

export const NO_COUNTRY_PROVIDERS: CountryProviders = { byCountry: {}, rest: NO_PROVIDERS }

/**
 * Код провайдера по форме, а не по списку: список знает админка, и она же
 * откажет (422) в способе, которого магазин не предлагает. Витрине достаточно
 * не пропустить к ней мусор — строку произвольной длины или с разметкой.
 */
export function isProviderCode(v: unknown): v is string {
  return typeof v === 'string' && /^[a-z][a-z0-9_]{1,31}$/.test(v)
}

/** Выбирать есть из чего — только из двух способов и больше. */
export function canChooseProvider(p: PaymentProviders): boolean {
  return p.providers.length >= 2
}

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
