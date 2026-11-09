/**
 * Статус заказа: `GET /api/orders/:number` → `GET /orders/:number?token=` админки.
 *
 * Токен приходит заголовком `X-Order-Token`, а не в адресе нашей ручки:
 * в адресах он осел бы в журналах веб-сервера и в заголовке Referer. Дальше, в
 * петлю админки, он уходит уже параметром — так устроен её контракт.
 *
 * Чужой или отсутствующий токен админка превращает в 404 намеренно: иначе по
 * разнице ответов можно перебрать номера заказов и узнать, какие существуют.
 * Витрина эту разницу тоже не делает.
 *
 * С пачек 10а–10в админка отдаёт и факты, без которых страница заказа вела в
 * тупик: деньги после отмены (`latePayment`), оплату на проверке
 * (`paymentUnderReview`), причину отмены (`cancelReason`), адрес, пункт
 * выдачи и трек доставки. Каждое значение проверяется здесь, на границе
 * (lib/order-facts): незнакомое — как «нет», а не текст в разметку.
 */

import { admik, failJson, money, okJson, overLimit } from '@/lib/admik'
import { isProviderCode, type OrderState } from '@/lib/checkout'
import { lineName } from '@/lib/catalog'
import { orderDeliveryOf, orderFactsOf } from '@/lib/order-facts'
import { parseOrderPayment } from '@/lib/pay-options'

export const dynamic = 'force-dynamic'

type AdmikOrderState = {
  number?: unknown
  status?: unknown
  paymentStatus?: unknown
  deliveryStatus?: unknown
  statusLabel?: unknown
  paymentStatusLabel?: unknown
  deliveryStatusLabel?: unknown
  itemsTotal?: unknown
  discountTotal?: unknown
  deliveryTotal?: unknown
  grandTotal?: unknown
  currency?: unknown
  promoCode?: unknown
  paymentMethod?: unknown
  paymentProvider?: unknown
  delivery?: unknown
  items?: { name?: unknown; sku?: unknown; qty?: unknown; unitPrice?: unknown; lineTotal?: unknown; isGift?: unknown }[]
  createdAt?: unknown
  latePayment?: unknown
  paymentUnderReview?: unknown
  cancelReason?: unknown
  /** Страна заказа: код ISO или `null`; поля нет — админка старее (lib/order-facts). */
  country?: unknown
  /**
   * Оплата в валюте (пачка 11, договор: «у оплаты — `currency`, `amount`»):
   * объект `payment` или плоские `paymentCurrency`, `paymentAmount`,
   * `paymentRate` — как отдаст админка; рубли — полей нет.
   */
  payment?: { currency?: unknown; amount?: unknown; rate?: unknown }
  paymentCurrency?: unknown
  paymentAmount?: unknown
  paymentRate?: unknown
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '')

export async function GET(
  request: Request,
  ctx: { params: Promise<{ number: string }> },
): Promise<Response> {
  // Лимит по IP: опрос статуса после банка — раз в 5 с, в бюджет он укладывается.
  const over = overLimit(request, 'status')
  if (over) return over

  const { number } = await ctx.params
  const token = request.headers.get('x-order-token')?.trim()
  const query = new URLSearchParams()
  if (token) query.set('token', token)

  const res = await admik<AdmikOrderState>(
    `/orders/${encodeURIComponent(number)}${query.size ? `?${query}` : ''}`,
  )
  if (!res.ok) return failJson(res)

  const raw = res.data ?? {}
  const state: OrderState = {
    number: text(raw.number) || number,
    status: text(raw.status),
    paymentStatus: text(raw.paymentStatus),
    deliveryStatus: text(raw.deliveryStatus),
    statusLabel: text(raw.statusLabel),
    paymentStatusLabel: text(raw.paymentStatusLabel),
    deliveryStatusLabel: text(raw.deliveryStatusLabel),
    itemsTotal: money(raw.itemsTotal),
    discountTotal: money(raw.discountTotal),
    deliveryTotal: money(raw.deliveryTotal),
    grandTotal: money(raw.grandTotal),
    currency: text(raw.currency) || 'RUB',
    promoCode: typeof raw.promoCode === 'string' ? raw.promoCode : null,
    paymentMethod: text(raw.paymentMethod),
    // Кем начинали оплачивать — им же кнопка «Оплатить» предложит продолжить.
    // `null` — оплату не начинали (ссылки не было), поля нет вовсе — админка
    // старее выбора способа, и судить по нему нельзя: «заказ принят» по `null`
    // сразу говорит «не удалось открыть оплату» (lib/checkout-pay).
    ...(raw.paymentProvider === undefined
      ? {}
      : { paymentProvider: isProviderCode(raw.paymentProvider) ? raw.paymentProvider : null }),
    delivery: orderDeliveryOf(raw.delivery),
    items: (raw.items ?? []).map((i) => ({
      // Без пустых частей варианта: «DUNE COCOA — микс 8–14 мм», а не
      // «…, изгиб —» — так строку собирает админка из своих данных.
      name: lineName(text(i.name)),
      sku: text(i.sku),
      qty: Math.trunc(Number(i.qty)) || 0,
      unitPrice: money(i.unitPrice),
      lineTotal: money(i.lineTotal),
      isGift: i.isGift === true,
    })),
    createdAt: text(raw.createdAt),
    ...orderFactsOf(raw),
  }
  const payment = parseOrderPayment(
    raw.payment ?? { currency: raw.paymentCurrency, amount: raw.paymentAmount, rate: raw.paymentRate },
  )
  if (payment) state.payment = payment
  return okJson(state)
}
