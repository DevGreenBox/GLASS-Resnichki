/**
 * Расчёт корзины: `POST /api/checkout/quote` → `POST /cart/quote` админки.
 *
 * Считает сервер, не витрина. Цены, скидки, стоимость доставки и итог витрина
 * не передаёт и не вычисляет — она показывает то, что вернула админка
 * (anti-tamper, docs/21 §0). Из браузера приходит только выбор покупателя:
 * какие позиции, сколько, промокод и куда везти.
 */

import {
  admik,
  errJson,
  failJson,
  money,
  okJson,
  parseDelivery,
  parseItems,
  readJson,
  resolveItems,
  str,
} from '@/lib/admik'
import type { Quote } from '@/lib/checkout'

/** Ответ админки: суммы — строки NUMERIC, чтобы не терять копейки. */
type AdmikQuote = {
  itemsTotal?: unknown
  discountTotal?: unknown
  deliveryTotal?: unknown
  grandTotal?: unknown
  currency?: unknown
  lines?: { name?: unknown; sku?: unknown; qty?: unknown; unitPrice?: unknown; lineTotal?: unknown; isGift?: unknown }[]
  promo?: { applied?: unknown; code?: unknown; discount?: unknown; reason?: unknown }
  delivery?: { free?: unknown; cost?: unknown; available?: unknown }
  fulfillable?: unknown
  issues?: { index?: unknown; code?: unknown }[]
}

function toQuote(raw: AdmikQuote): Quote {
  return {
    itemsTotal: money(raw.itemsTotal),
    discountTotal: money(raw.discountTotal),
    deliveryTotal: money(raw.deliveryTotal),
    grandTotal: money(raw.grandTotal),
    currency: typeof raw.currency === 'string' ? raw.currency : 'RUB',
    lines: (raw.lines ?? []).map((l) => ({
      name: typeof l.name === 'string' ? l.name : '',
      sku: typeof l.sku === 'string' ? l.sku : '',
      qty: Math.trunc(Number(l.qty)) || 0,
      unitPrice: money(l.unitPrice),
      lineTotal: money(l.lineTotal),
      isGift: l.isGift === true,
    })),
    promo: {
      applied: raw.promo?.applied === true,
      code: typeof raw.promo?.code === 'string' ? raw.promo.code : null,
      reason: typeof raw.promo?.reason === 'string' ? raw.promo.reason : null,
      discount: money(raw.promo?.discount),
    },
    delivery: {
      free: raw.delivery?.free === true,
      cost: money(raw.delivery?.cost),
      // Поля нет — считаем, что расчёт удался: так же трактует его админка.
      available: raw.delivery?.available !== false,
    },
    fulfillable: raw.fulfillable === true,
    issues: (raw.issues ?? []).map((i) => ({
      index: Math.trunc(Number(i.index)) || 0,
      code: typeof i.code === 'string' ? i.code : 'unknown',
    })),
  }
}

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request)
  if (!body) return errJson('bad-request', 400)

  const items = parseItems(body.items)
  if (!items) return errJson('bad-request', 400)

  const promoCode = str(body.promoCode, 64)
  const delivery = parseDelivery(body.delivery)

  const refs = await resolveItems(items)
  if (!refs.ok) return errJson(refs.code, refs.code === 'unavailable' ? 422 : 502, refs.slugs)

  const res = await admik<AdmikQuote>('/cart/quote', {
    method: 'POST',
    body: {
      items: refs.lines,
      ...(promoCode ? { promoCode } : {}),
      ...(delivery ? { delivery } : {}),
    },
  })
  if (!res.ok) return failJson(res)

  return okJson(toQuote(res.data ?? {}))
}
