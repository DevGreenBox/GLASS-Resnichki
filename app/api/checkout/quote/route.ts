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
  overLimit,
  parseDelivery,
  readJson,
  resolveFail,
  resolveItems,
  str,
  type AdmikLine,
} from '@/lib/admik'
import { getCatalog } from '@/lib/admik-catalog'
import type { Quote } from '@/lib/checkout'
import { itemsRefusal, parseItems, quoteIssues } from '@/lib/checkout-items'
import { slugFate } from '@/lib/catalog-snapshot'
import { promoKindOf } from '@/lib/checkout-pay'
import { deliveryReasonOf } from '@/lib/checkout-delivery'
import { lineName } from '@/lib/catalog'
import { DEFAULT_LOCALE, LOCALES } from '@/lib/i18n'
import { staleRefused } from '@/lib/item-refs'
import { parseForeign } from '@/lib/pay-options'

/** Ответ админки: суммы — строки NUMERIC, чтобы не терять копейки. */
type AdmikQuote = {
  itemsTotal?: unknown
  discountTotal?: unknown
  deliveryTotal?: unknown
  grandTotal?: unknown
  currency?: unknown
  lines?: { name?: unknown; sku?: unknown; qty?: unknown; unitPrice?: unknown; lineTotal?: unknown; isGift?: unknown }[]
  promo?: { applied?: unknown; code?: unknown; discount?: unknown; reason?: unknown; kind?: unknown }
  delivery?: { free?: unknown; cost?: unknown; available?: unknown; calculated?: unknown; reason?: unknown }
  fulfillable?: unknown
  issues?: { index?: unknown; code?: unknown; available?: unknown }[]
  /**
   * Итог в валюте иностранных вариантов оплаты (пачка 11, договор —
   * `totals.foreign`). Суммы у админки лежат прямо в `data`, поэтому читаем и
   * `data.foreign`, и `data.totals.foreign`.
   */
  foreign?: unknown
  totals?: { foreign?: unknown }
}

function toQuote(raw: AdmikQuote): Quote {
  const foreign = parseForeign(raw.totals?.foreign ?? raw.foreign)
  const deliveryReason = deliveryReasonOf(raw.delivery?.reason)
  return {
    itemsTotal: money(raw.itemsTotal),
    discountTotal: money(raw.discountTotal),
    deliveryTotal: money(raw.deliveryTotal),
    grandTotal: money(raw.grandTotal),
    currency: typeof raw.currency === 'string' ? raw.currency : 'RUB',
    lines: (raw.lines ?? []).map((l) => ({
      // Подарок по промокоду показывается этим названием — без «, изгиб —».
      name: typeof l.name === 'string' ? lineName(l.name) : '',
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
      // Вид кода — и когда эффекта нет: «бесплатная доставка применится после
      // выбора города», «к этим товарам не действует» (аудит A-08 Б).
      kind: promoKindOf(raw.promo?.kind),
    },
    delivery: {
      free: raw.delivery?.free === true,
      cost: money(raw.delivery?.cost),
      // Поля нет — считаем, что расчёт удался: так же трактует его админка.
      available: raw.delivery?.available !== false,
      // Посчитана ли стоимость по назначению (с 05.11.2026); нет поля — нет и
      // признака: витрина судит, как раньше, по `available` (`promoDelivery`).
      ...(typeof raw.delivery?.calculated === 'boolean' ? { calculated: raw.delivery.calculated } : {}),
      // Почему не посчитали (пачка 16): «посылка не проходит по весу или размеру»
      // или другой сбой СДЭК; старая админка поля не отдаёт — прежний текст.
      ...(deliveryReason ? { reason: deliveryReason } : {}),
    },
    fulfillable: raw.fulfillable === true,
    issues: (raw.issues ?? []).map((i) => ({
      index: Math.trunc(Number(i.index)) || 0,
      code: typeof i.code === 'string' ? i.code : 'unknown',
      // Сколько можно заказать (пачка 10б админки, Н5): «осталось N» вместо «уменьшите».
      ...(typeof i.available === 'number' && Number.isFinite(i.available) && i.available >= 0
        ? { available: Math.floor(i.available) }
        : {}),
    })),
    // Нет иностранных вариантов — поля нет вовсе: расчёт тот же, что раньше.
    ...(foreign ? { foreign } : {}),
  }
}

export async function POST(request: Request): Promise<Response> {
  // Лимит по IP — до всего остального: бот не должен тратить ни ключ, ни разбор.
  const over = overLimit(request, 'quote')
  if (over) return over

  const body = await readJson(request)
  if (!body) return errJson('bad-request', 400)

  /* Позиции сверяем с тем же каталогом, который показан покупателю: он
     приходит из админки и лежит в кэше, поэтому проверка не стоит запроса.
     Каталог не прочитан — оформлять нечего, и это не ошибка покупателя.
     Позиции, которой в каталоге нет, — 422 с её slug-ом, а не 400: на
     оформлении это «снято с продажи: <название>», а не «проверьте контакты»
     (аудит A-11; карточку не дочитали — «магазин не ответил», `itemsRefusal`). */
  // Каталог — языка страницы покупательницы (пачка 9а+): у каждого языка свой
  // срок кэша, и по русскому товар, заведённый минуты назад и уже видный на
  // /en, вышел бы «снятым с продажи». Старая вкладка без `lang` — русский.
  const lang = LOCALES.find((l) => l === body.lang) ?? DEFAULT_LOCALE
  // Из памяти процесса, мимо кэша данных Next: копия старше срока кэша
  // обновляется в фоне, ответ её не ждёт (пачка 9а8, lib/admik-catalog `read`).
  const catalog = await getCatalog(lang, 'route')
  const { products, ok } = catalog
  if (!ok) return errJson('upstream', 502)

  const parsed = parseItems(body.items, products)
  if (!parsed.ok) {
    // Снята или не дочитана — по каждой позиции отдельно (`slugFate`).
    const refusal = itemsRefusal(parsed, (slug) => slugFate(catalog, slug))
    return errJson(refusal.code, refusal.status, refusal.slugs)
  }
  const items = parsed.items

  const promoCode = str(body.promoCode, 64)
  const delivery = parseDelivery(body.delivery)

  const ask = (lines: AdmikLine[]) =>
    admik<AdmikQuote>('/cart/quote', {
      method: 'POST',
      body: {
        items: lines,
        ...(promoCode ? { promoCode } : {}),
        ...(delivery ? { delivery } : {}),
      },
      // Выбор сменился, пока считали, — браузер уже ждёт новый расчёт.
      signal: request.signal,
    })

  let refs = await resolveItems(items, products)
  if (!refs.ok) return resolveFail(refs)
  let res = await ask(refs.lines)
  if (!res.ok) return failJson(res)
  let quote = toQuote(res.data ?? {})

  /* Позицию, развёрнутую по копии соответствия slug → uuid (старше 10 минут),
     админка назвала снятой — копия могла держать uuid пересозданного варианта
     (пачка 9а8 после ревью, Р-1). «Снято» по копии не говорим: разворачиваем
     по свежему соответствию (ждём до 4 с) и считаем ещё раз; свежее не
     удалось, и снова «снято» по строке из копии — 502 «повторите» с её
     названием, а не «уберите товар» (повторное ревью, П-1). */
  if (refs.stale.length && staleRefused(quoteIssues(quote.issues, items).gone, refs.stale)) {
    refs = await resolveItems(items, products, { fresh: true })
    if (!refs.ok) return resolveFail(refs)
    res = await ask(refs.lines)
    if (!res.ok) return failJson(res)
    quote = toQuote(res.data ?? {})
    const retry = staleRefused(quoteIssues(quote.issues, items).gone, refs.stale)
    if (retry) return errJson('upstream', 502, retry)
  }

  return okJson(quote)
}
