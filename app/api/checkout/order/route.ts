/**
 * Создание заказа: `POST /api/checkout/order` → `POST /orders` админки.
 *
 * Идемпотентность. Браузер присылает `Idempotency-Key`, мы передаём его как
 * есть: по этому ключу админка на повтор отдаёт тот же заказ (200 вместо 201),
 * а не создаёт второй. Поэтому двойной клик, обрыв связи на ответе и повтор
 * из вкладки дают один заказ, а не три. Своего ключа не придумываем: ключ,
 * созданный на сервере, был бы новым на каждом запросе — то есть бесполезным.
 *
 * Оплата. Онлайн или при получении — решает магазин переменной окружения
 * (`ADMIK_PAYMENT_METHOD`, по умолчанию `cod`). При онлайн-оплате (`card`)
 * эта же ручка после создания заказа попросит у админки платёжную ссылку
 * (`initPayment`, `POST /payments/init`) и вернёт её витрине — та уведёт
 * покупателя на оплату. Чем платить, когда способов несколько (Т-Банк,
 * Продамус), выбирает покупатель: код приходит полем `paymentProvider` и
 * уходит в админку как `provider`. Здесь он проверяется только по форме —
 * предлагает ли магазин этот способ, знает админка, и чужой откажет 422. Нет
 * поля — способ выбирает админка. Сумму для оплаты считает админка по заказу
 * в БД, витрина её не передаёт. Ссылку выдать не удалось — заказ всё равно
 * создан, и ответ говорит об этом признаком `paymentError`.
 *
 * Ссылку отдаём браузеру, только если она `https:` (lib/checkout-pay,
 * `paymentUrl`); иная — как не выданная: `paymentError`.
 *
 * Страна покупателя уходит в заказ (`country` в `POST /orders`, админка
 * возвращает её в `GET /orders/:number`) и в ссылку (`country` в
 * `/payments/init`): способы у каждой страны свои, и список на оформлении взят
 * по ней же. Админка
 * ответила стране пустым списком — онлайн-оплаты у неё нет: заказ создаётся
 * способом «счёт» (`invoice`, `orderPaymentMethod`), а ссылку не просим вовсе
 * (админка откажет 422). Не `card`: неоплаченный онлайн-заказ админка через
 * два часа отменяет сама, и заказ пропал бы раньше, чем магазин свяжется с
 * покупателем. Это не сбой — признака `paymentError` нет, и «заказ принят»
 * пишет «магазин свяжется с вами», а не «не удалось открыть оплату» с
 * повтором, который не сработает никогда.
 *
 * Отказ админки в заказе (409, 422) называем по причине: нулевой итог при
 * онлайн-оплате, выключенный приём платежей, доставка, промокод, позиция,
 * остаток (lib/checkout-pay, `orderRefusal`). Раньше на всё это покупатель
 * читал «проверьте поля и промокод» (аудит B-17). С 04.11.2026 админка
 * называет причину машинным кодом (`reason`, docs/21 §2) — по нему и решаем;
 * текст — запасной путь для старой админки. Позиции отказа (`issues[].index`
 * — номер в `items` запроса) уходят в браузер slug-ами: «Нет в наличии:
 * <название>». Причина отказа промокода (`promoReason`) — полем: текст
 * витрина пишет на языке покупателя.
 *
 * Куда везти. Правила формы оформления повторены здесь, а не только в
 * браузере: старая вкладка, закэшированный скрипт или запрос мимо формы не
 * должны дать заказ, который нельзя отгрузить. Страна — только из тех, где
 * заказ оформляется на сайте (`servedOnline`), город — с кодом СДЭК из
 * подсказки, пункт выдачи — с кодом пункта. Отказ — 400 со своим кодом, форма
 * переводит его в человеческую строку.
 */

import {
  admik,
  errJson,
  failJson,
  isOnlinePayment,
  money,
  initPayment,
  okJson,
  overLimit,
  parseDelivery,
  parseProvider,
  paymentMethod,
  readJson,
  resolveFail,
  resolveItems,
  str,
} from '@/lib/admik'
import { getCatalog } from '@/lib/admik-catalog'
import { getPaymentOptions, getPaymentProviders } from '@/lib/admik-payments'
import { parseOption } from '@/lib/pay-options'
import { itemsRefusal, parseItems } from '@/lib/checkout-items'
import { slugFate } from '@/lib/catalog-snapshot'
import { validEmail, validName, validPhone, type OrderCreated } from '@/lib/checkout'
import { orderPaymentMethod, orderRefusal, orderRequestBody, paymentUrl, refusalField, refusalSlugs } from '@/lib/checkout-pay'
import { servedOnline } from '@/lib/checkout-delivery'
import { DEFAULT_LOCALE, LOCALES } from '@/lib/i18n'
import { staleRefused } from '@/lib/item-refs'

type AdmikOrder = {
  number?: unknown
  status?: unknown
  paymentStatus?: unknown
  grandTotal?: unknown
  currency?: unknown
  accessToken?: unknown
}

export async function POST(request: Request): Promise<Response> {
  // Лимит по IP — до всего остального: заказ держит резерв остатка, и бот не
  // должен ни набирать заказы, ни тратить на них ключ (аудит D-01).
  const over = overLimit(request, 'order')
  if (over) return over

  const body = await readJson(request)
  if (!body) return errJson('bad-request', 400)

  /* Позиции сверяем с тем же каталогом, который показан покупателю: он
     приходит из админки и лежит в кэше, поэтому проверка не стоит запроса.
     Каталог не прочитан — оформлять нечего, и это не ошибка покупателя.
     Позиции, которой в каталоге нет, — 422 с её slug-ом (аудит A-11), как и в
     расчёте (`itemsRefusal`). */
  // Каталог — языка страницы покупательницы (пачка 9а+), как и в расчёте:
  // по каталогу другого языка товар, заведённый минуты назад, вышел бы снятым.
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

  // Страна — до контактов и доставки: покупателю из неё нужен не разбор
  // полей, а «напишите менеджеру».
  const country = str(body.country, 8)?.toUpperCase() ?? ''
  if (!servedOnline(country)) return errJson('country', 400)

  // Контакты проверяем теми же правилами, что и браузер: проверка в браузере —
  // подсказка покупателю, эта — граница доверия.
  const c = (typeof body.customer === 'object' && body.customer !== null ? body.customer : {}) as Record<string, unknown>
  const customer = {
    name: str(c.name, 200) ?? '',
    email: str(c.email, 254) ?? '',
    phone: str(c.phone, 40) ?? '',
  }
  if (!validName(customer.name) || !validPhone(customer.phone)) return errJson('invalid', 422)
  // Почта — тем же правилом, что у админки (A-20); отказ — на поле почты.
  if (!validEmail(customer.email)) return errJson('invalid', 422, undefined, undefined, undefined, 'email')

  // Город и пункт смотрим по сырому телу, а не только через `parseDelivery`:
  // пункт выдачи без кода она возвращает пустым, как неполный выбор, и вместо
  // «выберите пункт» покупатель получил бы общий отказ. Порядок — как в форме.
  const d = (typeof body.delivery === 'object' && body.delivery !== null ? body.delivery : {}) as Record<string, unknown>
  // Код города — только из подсказки СДЭК: по одному названию СДЭК угадывает
  // сам, а одноимённых городов у него десятки.
  const cityCode = Math.trunc(Number(d.cityCode))
  if (!Number.isFinite(cityCode) || cityCode <= 0 || !str(d.city, 200)) return errJson('no-city', 400)
  if (d.type === 'pvz' && !str(d.pvzCode, 64)) return errJson('no-pvz', 400)
  const delivery = parseDelivery(d)
  if (!delivery) return errJson('invalid', 422)
  // Курьеру нужен адрес. Без него заказ некуда отгрузить, и админка его тоже
  // не примет (CreateOrderSchema).
  if (delivery.type === 'courier' && !delivery.address) return errJson('invalid', 422)

  const promoCode = str(body.promoCode, 64)
  const comment = str(body.comment, 2000)
  const provider = parseProvider(body.paymentProvider)
  const idempotencyKey = request.headers.get('idempotency-key')?.trim().slice(0, 200)

  // Сначала свежее соответствие slug → uuid (пачка 9а8 после ревью, Р-1): копия
  // старше 10 минут ждёт обновления до 4 с. Свежее не удалось (карточка висит
  // или падает) — по копии (повторное ревью, П-1): иначе товар с такой
  // карточкой не оформлялся бы весь сбой; товар и вариант проверяет админка.
  const refs = await resolveItems(items, products, { fresh: true })
  if (!refs.ok) return resolveFail(refs)

  // Онлайн-оплаты у страны нет (пустой список админки, под тем же кэшем, что
  // на оформлении) — заказ «счётом»: магазин свяжется, а автоотмена
  // неоплаченных онлайн-заказов его не тронет. Список не прочитан (сбой,
  // старая админка) — способ магазина: решит админка при выдаче ссылки.
  const shopMethod = paymentMethod()
  const noOnline = isOnlinePayment(shopMethod) && (await getPaymentProviders(country)).none === true
  const method = orderPaymentMethod(shopMethod, noOnline)
  const res = await admik<AdmikOrder>('/orders', {
    method: 'POST',
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
    // Выбрана СБП — так и в заказе: менеджер видит то, что выбрала покупательница.
    body: orderRequestBody({
      items: refs.lines,
      customer,
      delivery,
      paymentMethod: method === 'card' && body.paymentOption === 'sbp_rub' ? 'sbp' : method,
      promoCode,
      comment,
      country,
    }),
  })
  if (!res.ok) {
    if (res.status === 422 || res.status === 409) {
      // 409 без причины — старая админка: у неё это только нехватка остатка.
      const code = res.status === 409 && !res.detail?.reason ? 'no-stock' : orderRefusal(res.detail)
      // «Позиция недоступна» по строке из копии соответствия — не «снято», а
      // «повторите» с её названием (П-1): копия могла держать прежний uuid.
      const retry = code === 'unavailable' ? staleRefused(refusalSlugs(res.detail, items), refs.stale, true) : null
      if (retry) {
        console.error(
          `[checkout] админка не приняла позиции из копии соответствия (${res.status} ${res.detail?.reason ?? '—'}): ${retry.join(', ')} — отвечаем «повторите»`,
        )
        return errJson('upstream', 502, retry)
      }
      // Текст и причина админки — в журнал: по ним видно, что именно не
      // понравилось, когда причина нам незнакома. Личных данных в них нет.
      console.error(
        `[checkout] админка не приняла заказ (${res.status} ${res.detail?.reason ?? '—'} → ${code}): ${res.detail?.message ?? '—'}`,
      )
      return errJson(
        code,
        res.status,
        refusalSlugs(res.detail, items),
        undefined,
        code === 'promo' ? res.detail?.promoReason : undefined,
      )
    }
    // Схема админки не приняла почту, которую пропустила наша проверка: отказ
    // — на поле почты, а не общее «проверьте контакты» (аудит A-20). Заказа
    // нет — 422, и следующая отправка уйдёт новым ключом.
    const field = refusalField(res.status, res.detail)
    if (field) {
      console.error(`[checkout] админка не приняла почту покупателя: ${res.detail?.message ?? '—'}`)
      return errJson('invalid', 422, undefined, undefined, undefined, field)
    }
    return failJson(res)
  }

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

  // Заказ «счётом» (онлайн-оплаты у страны нет) — ссылку не просим: заказ
  // ждёт, пока магазин свяжется.
  if (isOnlinePayment(method)) {
    // На повтор оформления (тот же Idempotency-Key, админка вернула прежний
    // заказ) админка отдаёт ту же живую ссылку, а не создаёт второй платёж.
    // Вариант оплаты (пачка 11: рубли, доллары, евро) — с ним провайдера решает
    // админка, а ссылку сверяем с провайдером варианта из списка страны.
    const option = parseOption(body.paymentOption, await getPaymentOptions(country))
    const pay = await initPayment(request, lang, number, accessToken, provider, country, option)
    // Заказ уже создан, и отменять его из-за неудавшейся инициации оплаты
    // нельзя. Витрина покажет «заказ принят» с «не удалось открыть оплату» и
    // кнопкой повтора — покупатель повторит сам, а в журнале останется причина.
    const url = pay.ok ? paymentUrl(pay.data?.paymentUrl) : null
    if (url) {
      created.paymentUrl = url
    } else {
      created.paymentError = true
      const why = pay.ok
        ? typeof pay.data?.paymentUrl === 'string'
          ? 'ссылка не https'
          : 'ответ без ссылки'
        : `${pay.status} ${pay.code}`
      console.error(
        `[checkout] заказ ${number} создан, но ссылку на оплату получить не удалось (${option ? `вариант ${option.id}` : (provider ?? 'способ по умолчанию')}: ${why})`,
      )
    }
  }

  return okJson(created, res.status === 200 ? 200 : 201)
}
