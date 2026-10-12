/**
 * Создание заказа: `POST /api/checkout/order` → `POST /orders` админки.
 *
 * Идемпотентность. Браузер присылает `Idempotency-Key`, мы передаём его как
 * есть: по этому ключу админка на повтор отдаёт тот же заказ (200 вместо 201),
 * а не создаёт второй. Поэтому двойной клик, обрыв связи на ответе и повтор
 * из вкладки дают один заказ, а не три. Своего ключа не придумываем: ключ,
 * созданный на сервере, был бы новым на каждом запросе — то есть бесполезным.
 *
 * Оплата. Способ задаёт магазин переменной окружения, а не покупатель:
 * по умолчанию `cod` — при получении. Когда подключат эквайринг
 * (`ADMIK_PAYMENT_METHOD=card`), эта же ручка после создания заказа попросит у
 * админки платёжную ссылку и вернёт её витрине — та уведёт покупателя на
 * оплату. Сумму для оплаты считает админка по заказу в БД, витрина её не
 * передаёт.
 */

import {
  admik,
  errJson,
  failJson,
  isOnlinePayment,
  money,
  okJson,
  parseDelivery,
  parseItems,
  paymentMethod,
  readJson,
  resolveItems,
  str,
} from '@/lib/admik'
import { getCatalog } from '@/lib/admik-catalog'
import { validEmail, validName, validPhone, type OrderCreated } from '@/lib/checkout'
import { DEFAULT_LOCALE, LOCALES } from '@/lib/i18n'

type AdmikOrder = {
  number?: unknown
  status?: unknown
  paymentStatus?: unknown
  grandTotal?: unknown
  currency?: unknown
  accessToken?: unknown
}

type AdmikPayment = { paymentUrl?: unknown }

/**
 * Публичный адрес витрины для ссылки возврата из эквайринга.
 *
 * `request.url` за прокси несёт внутренний адрес (`http://127.0.0.1:3000`) —
 * на него браузер покупателя не вернётся. Поэтому сначала переменная
 * окружения с боевым доменом, и только потом адрес запроса.
 */
function siteUrl(request: Request): string | null {
  const env = (process.env.NEXT_PUBLIC_SITE_URL ?? process.env.SITE_URL ?? '').trim()
  if (env) return env.replace(/\/+$/, '')
  try {
    return new URL(request.url).origin
  } catch {
    return null
  }
}

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request)
  if (!body) return errJson('bad-request', 400)

  /* Позиции сверяем с тем же каталогом, который показан покупателю: он
     приходит из админки и лежит в кэше, поэтому проверка не стоит запроса.
     Каталог не прочитан — оформлять нечего, и это не ошибка покупателя. */
  const { products, ok } = await getCatalog(DEFAULT_LOCALE)
  if (!ok) return errJson('upstream', 502)

  const items = parseItems(body.items, products)
  if (!items) return errJson('bad-request', 400)

  // Контакты проверяем теми же правилами, что и браузер: проверка в браузере —
  // подсказка покупателю, эта — граница доверия.
  const c = (typeof body.customer === 'object' && body.customer !== null ? body.customer : {}) as Record<string, unknown>
  const customer = {
    name: str(c.name, 200) ?? '',
    email: str(c.email, 254) ?? '',
    phone: str(c.phone, 40) ?? '',
  }
  if (!validName(customer.name) || !validEmail(customer.email) || !validPhone(customer.phone)) {
    return errJson('invalid', 422)
  }

  const delivery = parseDelivery(body.delivery)
  if (!delivery || !delivery.city) return errJson('invalid', 422)
  // Курьеру нужен адрес, пункту выдачи — код. Без них заказ некуда отгрузить,
  // и админка его тоже не примет (CreateOrderSchema).
  if (delivery.type === 'courier' && !delivery.address) return errJson('invalid', 422)
  if (delivery.type === 'pvz' && !delivery.pvzCode) return errJson('invalid', 422)

  const promoCode = str(body.promoCode, 64)
  const comment = str(body.comment, 2000)
  const lang = LOCALES.find((l) => l === body.lang) ?? LOCALES[0]
  const idempotencyKey = request.headers.get('idempotency-key')?.trim().slice(0, 200)

  const refs = await resolveItems(items, products)
  if (!refs.ok) return errJson(refs.code, refs.code === 'unavailable' ? 422 : 502, refs.slugs)

  const method = paymentMethod()
  const res = await admik<AdmikOrder>('/orders', {
    method: 'POST',
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
    body: {
      items: refs.lines,
      customer,
      delivery,
      paymentMethod: method,
      ...(promoCode ? { promoCode } : {}),
      ...(comment ? { comment } : {}),
    },
  })
  if (!res.ok) return failJson(res)

  const number = typeof res.data?.number === 'string' ? res.data.number : ''
  const accessToken = typeof res.data?.accessToken === 'string' ? res.data.accessToken : ''
  if (!number || !accessToken) {
    // Заказ, скорее всего, создан, но витрине нечего показать и нечем открыть
    // статус. Молчать нельзя: покупатель решит, что заказа нет, и оформит второй.
    console.error('[checkout] админка вернула заказ без номера или токена')
    return errJson('upstream', 502)
  }

  const created: OrderCreated = {
    number,
    accessToken,
    status: typeof res.data?.status === 'string' ? res.data.status : '',
    paymentStatus: typeof res.data?.paymentStatus === 'string' ? res.data.paymentStatus : '',
    grandTotal: money(res.data?.grandTotal),
    currency: typeof res.data?.currency === 'string' ? res.data.currency : 'RUB',
  }

  if (isOnlinePayment(method)) {
    const site = siteUrl(request)
    const pay = await admik<AdmikPayment>('/payments/tbank/init', {
      method: 'POST',
      body: {
        orderNumber: number,
        accessToken,
        ...(site ? { returnUrl: `${site}/${lang}/checkout/done?number=${encodeURIComponent(number)}` } : {}),
      },
    })
    // Заказ уже создан, и отменять его из-за неудавшейся инициации оплаты
    // нельзя. Витрина покажет «заказ принят» без ссылки на оплату — магазин
    // свяжется с покупателем, а в журнале останется причина.
    if (pay.ok && typeof pay.data?.paymentUrl === 'string') {
      created.paymentUrl = pay.data.paymentUrl
    } else if (!pay.ok) {
      console.error(`[checkout] заказ ${number} создан, но оплату инициировать не удалось (${pay.code})`)
    }
  }

  return okJson(created, res.status === 200 ? 200 : 201)
}
