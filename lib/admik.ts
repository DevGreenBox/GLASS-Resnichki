/**
 * Серверный клиент Storefront API админки Admik.
 *
 * Витрина не ходит в админку из браузера: ключ Storefront API и внутренний
 * адрес админки живут только здесь, а браузер разговаривает с собственными
 * ручками витрины (`app/api/*`). Поэтому в ответах нет ни ключа, ни адреса,
 * ни русских сообщений админки — только коды, которые витрина переводит сама.
 *
 * Схема доступа на бою такая же, как у уже работающего `ADMIK_BLOG_URL`:
 * напрямую на петлю админки (`http://127.0.0.1:3001/api/storefront/v1`) со
 * своими заголовками. Вход Caddy на :3010 для этого не годится — он
 * переписывает путь по одному handle на ручку, а чекауту нужны шесть ручек,
 * включая адрес с номером заказа внутри пути.
 *
 * Авторизация — по ключу: `authorizeStorefront` в админке пускает по
 * совпадению ключа ИЛИ по разрешённому Origin. Origin отправляем тоже, тем
 * самым значением, что уже стоит в ADMIK_ORIGIN: он нужен админке для
 * CORS-заголовков и остаётся вторым путём, если ключ однажды разъедется.
 *
 * Переменные окружения витрины (на бою — drop-in юнита glass.service):
 *   ADMIK_API_URL        — http://127.0.0.1:3001/api/storefront/v1 (обязательна;
 *                          без неё оформление честно отвечает «не подключено»);
 *   ADMIK_API_KEY        — ключ из STOREFRONT_API_KEY админки (/opt/admin/.env);
 *   ADMIK_ORIGIN         — https://glassowm.com (уже задана для остальных ручек);
 *   ADMIK_PAYMENT_METHOD — способ оплаты заказа, по умолчанию `cod`;
 *   ADMIK_CATALOG_TTL    — на сколько секунд кэшируются каталог и реквизиты
 *                          продавца (см. admik-catalog, admik-seller); реквизиты —
 *                          не дольше минуты (`settingsTtl`);
 *   ADMIK_CITIES_PER_MIN, ADMIK_PVZ_PER_MIN — общий на все адреса бюджет
 *                          подсказок городов и пунктов выдачи в минуту, по
 *                          умолчанию 600 и 300 (lib/rate-limit, `sharedBudgets`);
 *   NEXT_PUBLIC_SITE_URL — публичный адрес витрины, нужен для возврата из оплаты.
 * В репозитории значений нет и быть не должно: ключ живёт только в окружении.
 */

import type { Product } from './catalog'
import { isProviderCode, type ApiErrorCode, type CheckoutItem, type DeliveryChoice } from './checkout'
import { paymentInitRequest, readRefusal, refusalRetryAfter, type PromoReason, type RefusalDetail } from './checkout-pay'
import { BUDGETS, SHARED_KEY, clientIp, limiter, sharedLimiter, type LimitRoute, type SharedRoute } from './rate-limit'
import { Lanes, ReadLog, catalogTtl, goneWindow, readFresh, readLive } from './catalog-snapshot'
import { withDeadline } from './deadline'
import { liveRouteHandler } from './render-mode'
import { REF_WAIT_MS, refOf, resolveWith, type AdmikLine, type RefGot } from './item-refs'
import { loggedPath } from './log-path'
import { LogGate, skippedNote } from './log-gate'
import { processState } from './process-state'

// Ключ не должен попасть в браузерный бандл. Пакета `server-only` в
// зависимостях нет, поэтому страховка своя: модуль падает громко, если его
// затянет клиентский компонент, а не утекает тихо.
if (typeof window !== 'undefined') {
  throw new Error('lib/admik: серверный модуль не должен попадать в браузер')
}

/** Сколько ждём админку. Петля отвечает за миллисекунды; СДЭК — за секунды. */
const TIMEOUT_MS = 12_000

/**
 * Способ оплаты, с которым уходят заказы.
 *
 * По умолчанию `cod` — оплата при получении. Переключение на онлайн-оплату —
 * это одна переменная окружения: `ADMIK_PAYMENT_METHOD=card`. Тогда ручка
 * заказа после создания сама попросит у админки платёжную ссылку
 * (`initPayment` ниже) и витрина уведёт на неё покупателя. Каким сервисом
 * платить (Т-Банк, Продамус), окружение не задаёт: список способов отдаёт
 * админка, а выбирает покупатель. Список значений — перечисление
 * `PAYMENT_METHODS` админки.
 */
export const PAYMENT_METHODS = ['cod', 'card', 'sbp', 'cdek_pay', 'invoice'] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

export function paymentMethod(): PaymentMethod {
  const v = process.env.ADMIK_PAYMENT_METHOD?.trim()
  return (PAYMENT_METHODS as readonly string[]).includes(v ?? '') ? (v as PaymentMethod) : 'cod'
}

/** Онлайн-оплата: заказ создан, но до оплаты его надо увести на платёжную страницу. */
export function isOnlinePayment(method: PaymentMethod): boolean {
  return method === 'card' || method === 'sbp'
}

/**
 * Публичный адрес витрины для ссылок возврата из эквайринга.
 *
 * `request.url` за прокси несёт внутренний адрес (`http://127.0.0.1:3000`) —
 * на него браузер покупателя не вернётся. Поэтому сначала переменная
 * окружения с боевым доменом, и только потом адрес запроса.
 */
export function siteUrl(request: Request): string | null {
  const env = (process.env.NEXT_PUBLIC_SITE_URL ?? process.env.SITE_URL ?? '').trim()
  if (env) return env.replace(/\/+$/, '')
  try {
    return new URL(request.url).origin
  } catch {
    return null
  }
}

/**
 * Куда банк вернёт покупателя после оплаты ЭТОГО заказа: при успехе — на
 * «заказ принят» (там виден итог оплаты), при неуспехе — на страницу заказа с
 * пометкой, где можно оплатить ещё раз. Админка пропустит только свой домен.
 */
export function paymentReturn(
  request: Request,
  lang: string,
  number: string,
): { successUrl: string; failUrl: string } | null {
  const site = siteUrl(request)
  if (!site) return null
  const n = encodeURIComponent(number)
  return {
    successUrl: `${site}/${lang}/checkout/done?number=${n}`,
    failUrl: `${site}/${lang}/orders/${n}?payment=failed`,
  }
}

/** Тело запроса ссылки на оплату в админку (`POST /payments/init`). */
export function paymentInitBody(
  request: Request,
  lang: string,
  number: string,
  accessToken: string,
): Record<string, string> {
  const back = paymentReturn(request, lang, number)
  return {
    orderNumber: number,
    accessToken,
    language: lang,
    // returnUrl — прежнее имя successUrl: его понимает и админка до 26.10.2026.
    ...(back ? { successUrl: back.successUrl, failUrl: back.failUrl, returnUrl: back.successUrl } : {}),
  }
}

type Config = { base: string; key: string | null; origin: string }

/**
 * Адрес админки и ключ — только из окружения. Без адреса оформление не
 * работает вовсе, и ручка честно говорит это словами, как ручка подписки
 * говорит про неподключённую рассылку.
 */
function config(): Config | null {
  const base = process.env.ADMIK_API_URL?.trim().replace(/\/+$/, '')
  if (!base) return null
  return {
    base,
    // Ключ не обязателен: админка пускает и по разрешённому Origin. Но на бою
    // он задан, и это единственный путь, который не зависит от того, как
    // прокси перепишет заголовки.
    key: process.env.ADMIK_API_KEY?.trim() || null,
    origin:
      process.env.ADMIK_ORIGIN?.trim() ||
      process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
      'https://glassowm.com',
  }
}

export type AdmikResult<T> =
  | {
      ok: true
      status: number
      data: T
      /**
       * Когда админка отдала этот ответ (мс, по заголовку `Date`; нет его —
       * время чтения). Из кэша данных Next ответ приходит с прежними
       * заголовками, и по этому времени видно, насколько он старый: копия
       * каталога в памяти процесса не перезаписывается более старой
       * (lib/catalog-snapshot, `ReadLog`, пачка 9а5).
       */
      fetchedAt?: number
    }
  | {
      ok: false
      status: number
      code: ApiErrorCode
      /**
       * `Retry-After` админки в секундах. Его ставят отказ сменить способ
       * оплаты, пока жива ссылка Продамуса (409, docs/21 §4), и лимит ключа
       * витрины (429; без заголовка — минута, `refusalRetryAfter`). Витрина
       * ходит в админку с сервера и видит заголовок — браузеру он через CORS
       * не достался бы, поэтому дальше идёт полем ответа.
       */
      retryAfter?: number
      /**
       * Отказ самой админки — только для сервера: код, текст и, с 04.11.2026,
       * машинная причина с позициями и причиной промокода (docs/21 §2). По ним
       * ручка заказа называет причину отказа (lib/checkout-pay, `orderRefusal`).
       * В браузер текст не уходит: он по-русски, а витрина говорит на трёх языках.
       */
      detail?: RefusalDetail
      /**
       * Админка не ответила за время ожидания (`TimeoutError`), а не отказала
       * соединением или 5xx. Висящей админке второй запрос сразу не нужен —
       * он повис бы так же (lib/catalog-snapshot, `missOf`).
       */
      timedOut?: true
    }

/** Ответ админки: успех `{ data }`, ошибка `{ error: { code, message, …уточнения } }`. */
type Envelope = { data?: unknown; error?: { code?: string; message?: string } }

/**
 * Одинаковые строки сбоев — одна в минуту, со счётчиком (lib/log-gate, пачка
 * 9а8, М-1): простой админки на 30 с давал сотни строк «нет ответа». Одна на
 * процесс (lib/process-state).
 */
const quiet = processState('admik.log-gate', () => new LogGate())

/**
 * Строка сбоя в журнал: у чтений — одна вида в минуту (`quiet`), у записи —
 * каждая (пачка 9а8 после ревью, мелочь 2): `POST /orders` и `/payments/init`
 * без ответа или с 5xx — это заказ или ссылка, которых покупательница не
 * получила, и для разбора «оформляла, а заказа нет» нужна строка на каждое
 * событие. Чтение — GET и расчёт корзины (`POST /cart/quote`: заказа он не
 * создаёт; так же их делит и лимит ключа админки).
 */
function logFailure(method: string, path: string, kind: string, message: string, detail?: string): void {
  const read = method === 'GET' || loggedPath(path) === '/cart/quote'
  const gate = read ? quiet.pass(kind) : { skipped: 0 }
  if (!gate) return
  const note = skippedNote(gate, quiet.windowMs)
  if (detail === undefined) console.error(message + note)
  else console.error(message, detail + note)
}

/** Ручки, которым кэш данных уже запрещали, — строка в журнал одна на вид адреса. */
const routeCacheWarned = processState('admik.route-cache-warned', () => new Set<string>())

/**
 * Защита от ловушки Next (повторное ревью 9а8): ручка на запросе покупательницы
 * просит кэш данных — `true`, и запрос пойдёт мимо него. Фоновые обновления
 * протухших записей идут без нашего таймаута, а в Next 16.2.12 ответ ручки ещё и
 * ждал их перед концом (lib/render-mode, `liveRouteHandler`). Сейчас ни одна ручка
 * кэш данных не читает (каталог — `getCatalog(…, 'route')`, соответствия и
 * способы оплаты — мимо кэша), это стережёт lib/route-cache.test.ts; эта
 * проверка — на случай косвенного пути через общий код.
 */
function routeRefusesCache(path: string): boolean {
  if (!liveRouteHandler()) return false
  const kind = pathKind(path)
  if (!routeCacheWarned.has(kind)) {
    routeCacheWarned.add(kind)
    console.error(
      `[admik] ${loggedPath(path)}: кэш данных в ручке на запросе — читаем мимо него: ответ ручки ждал бы его фоновое обновление (lib/render-mode, liveRouteHandler)`,
    )
  }
  return true
}

/** Вид адреса для журнала: карточка и заказ — без своего slug и номера. */
function pathKind(path: string): string {
  return loggedPath(path).replace(/^\/(products|orders)\/[^/]+/, '/$1/*')
}

/**
 * Код ошибки админки → код витрины.
 *
 * `unauthorized`/`forbidden` — это не ошибка покупателя, а разъехавшийся ключ
 * или Origin. Покупателю показываем то же, что при незаданном адресе
 * («оформление не подключено»), а в журнал пишем, что именно отказало:
 * иначе магазин молча перестаёт продавать.
 */
function mapError(status: number, code: string | undefined, path: string, method = 'GET'): ApiErrorCode {
  switch (status) {
    case 400:
      return 'bad-request'
    case 401:
    case 403:
      console.error(`[admik] ${loggedPath(path)}: отказ авторизации (${status} ${code ?? '—'}) — проверьте ADMIK_API_KEY и ADMIK_ORIGIN`)
      return 'not-configured'
    case 404:
      // `module_disabled` приходит тем же 404: модуль заказов или СДЭК выключен
      // в админке. Для витрины это неработающее оформление, а не «нет заказа».
      if (code === 'module_disabled') {
        console.error(`[admik] ${loggedPath(path)}: модуль выключен в админке`)
        return 'not-configured'
      }
      return 'not-found'
    case 409:
      return 'no-stock'
    case 422:
      return 'invalid'
    case 429:
      // Кончился общий лимит ключа витрины: отказывает всё оформление сразу.
      // В журнал — каждый раз: это не бот у входа (того отсекает `overLimit`),
      // а потолок ключа, и по этой строке его и ловят (аудит D-02).
      console.error(`[admik] ${loggedPath(path)}: ответ 429 — лимит ключа витрины в админке исчерпан`)
      return 'rate'
    default: {
      // Сбой админки (5xx): у чтений — одна строка вида в минуту (М-1, пачка 9а8), у записи — каждая.
      logFailure(
        method,
        path,
        `status ${pathKind(path)} ${status} ${code ?? '—'}`,
        `[admik] ${loggedPath(path)}: ответ ${status} (${code ?? '—'})`,
      )
      return 'upstream'
    }
  }
}

/**
 * Запрос к админке. Возвращает либо данные, либо код ошибки — исключений не
 * бросает: обработчику ручки нечего делать с исключением, кроме 500, а 500
 * покупателю ничего не объясняет.
 */
export async function admik<T>(
  path: string,
  init?: {
    method?: 'GET' | 'POST'
    body?: unknown
    headers?: Record<string, string>
    /**
     * Сколько секунд ответ можно отдавать из кэша Next. Задаётся только для
     * каталога, реквизитов продавца и списка способов оплаты: они одни на
     * всех посетителей и меняются не на каждый клик.
     * Без этого поля запрос не кэшируется вовсе — так и нужно расчёту
     * корзины, статусу заказа и адресам СДЭК.
     *
     * В ручке на запросе покупательницы поле не действует — запрос идёт мимо
     * кэша данных (повторное ревью 9а8; lib/render-mode, `liveRouteHandler`):
     * фоновое обновление протухшей записи идёт без нашего таймаута, до 300 с, а
     * в Next 16.2.12 ответ ручки ещё и ждал его.
     */
    revalidate?: number
    /** Метка кэша — чтобы сбросить каталог целиком одним `revalidateTag`. */
    tags?: string[]
    /**
     * Своё ожидание, в миллисекундах, вместо общего `TIMEOUT_MS`. Для запросов,
     * без которых страница всё равно рисуется (список способов оплаты): ждать
     * их двенадцать секунд значит держать покупателя перед пустым экраном
     * ради выбора, который можно и не показать.
     */
    timeoutMs?: number
    /**
     * Сигнал запроса покупателя (`request.signal` ручки). Браузер бросил
     * запрос — покупатель уже сменил город — бросаем и мы, не дожидаясь
     * админки: поток витрины не висит на ответе, который никто не прочтёт.
     * Только для расчёта. Подсказкам и пунктам выдачи — нет: их загрузка
     * общая для всех, кто ждёт тот же ключ кэша (lib/ttl-cache, `load`), и
     * ушедший первым не должен ронять её остальным. Заказу и оплате — тоже
     * нет: начатый заказ доводится до конца, даже если покупатель закрыл
     * вкладку.
     */
    signal?: AbortSignal
  },
): Promise<AdmikResult<T>> {
  const cfg = config()
  if (!cfg) return { ok: false, status: 501, code: 'not-configured' }

  const headers: Record<string, string> = {
    accept: 'application/json',
    // Админка читает и `X-Storefront-Key`, и `X-Api-Key` (API_KEY_HEADERS).
    // Шлём первый — он именной, второй остаётся на случай чужого прокси.
    ...(cfg.key ? { 'X-Storefront-Key': cfg.key, 'X-Api-Key': cfg.key } : {}),
    Origin: cfg.origin,
    ...init?.headers,
  }
  if (init?.body !== undefined) headers['content-type'] = 'application/json'

  const timeoutMs = init?.timeoutMs ?? TIMEOUT_MS
  const viaCache = init?.revalidate !== undefined && !routeRefusesCache(path)
  let res: Response
  let payload: Envelope | null
  try {
    const work = (async () => {
      const r = await fetch(`${cfg.base}${path}`, {
        method: init?.method ?? 'GET',
        headers,
        body: init?.body === undefined ? undefined : JSON.stringify(init.body),
        // Расчёт корзины и статус заказа кэшировать нельзя: остаток и статус
        // меняются, а ответ на чужую корзину в кэше — это чужие данные. Каталог
        // наоборот: он общий и просит кэша — тогда и только тогда приходит
        // `revalidate`.
        ...(viaCache && init?.revalidate !== undefined
          ? { next: { revalidate: init.revalidate, tags: init.tags } }
          : { cache: 'no-store' as const }),
        signal: init?.signal
          ? AbortSignal.any([init.signal, AbortSignal.timeout(timeoutMs)])
          : AbortSignal.timeout(timeoutMs),
      })
      return { r, payload: (await r.json().catch(() => null)) as Envelope | null }
    })()
    // Через кэш данных Next — своё ожидание поверх `fetch` (lib/deadline, пачка
    // 9а8 после ревью, Р-2): обновляя протухшую запись, Next наш `signal` не
    // передаёт, и в перерисовке ISR запрос к зависшей админке держал отрисовку
    // до 300 с. Мимо кэша (`no-store`) `signal` доходит и так.
    ;({ r: res, payload } = viaCache ? await withDeadline(work, timeoutMs) : await work)
  } catch (e) {
    // Покупатель ушёл сам — это не сбой админки, и в журнал ему не место.
    // Ответ всё равно никто не прочтёт; 499 — «клиент закрыл запрос».
    if (init?.signal?.aborted) return { ok: false, status: 499, code: 'upstream' }
    // Сеть, таймаут, упавший контейнер админки. Подробность — в журнал (у
    // чтений — одна строка вида в минуту, М-1; у записи — каждая), покупателю —
    // «не дозвонились».
    const why = e instanceof Error ? e.message : String(e)
    const method = init?.method ?? 'GET'
    logFailure(
      method,
      path,
      `noanswer ${pathKind(path)} ${why}`,
      `[admik] ${loggedPath(path)}: нет ответа`,
      why,
    )
    const timedOut = (e as { name?: unknown } | null)?.name === 'TimeoutError'
    return { ok: false, status: 502, code: 'upstream', ...(timedOut ? { timedOut: true as const } : {}) }
  }

  if (!res.ok) {
    const retryAfter = refusalRetryAfter(res.status, res.headers.get('retry-after'))
    return {
      ok: false,
      status: res.status,
      code: mapError(res.status, payload?.error?.code, path, init?.method ?? 'GET'),
      ...(retryAfter ? { retryAfter } : {}),
      detail: readRefusal(payload?.error),
    }
  }
  const dated = Date.parse(res.headers.get('date') ?? '')
  return {
    ok: true,
    status: res.status,
    data: (payload?.data ?? null) as T,
    fetchedAt: Number.isFinite(dated) ? dated : Date.now(),
  }
}

/* ─── Ссылка на оплату ────────────────────────────────────────────────────── */

/** Код провайдера из тела запроса браузера: не по форме — как будто его нет. */
export function parseProvider(raw: unknown): string | undefined {
  return isProviderCode(raw) ? raw : undefined
}

export type AdmikPayment = { provider?: unknown; paymentUrl?: unknown }

/**
 * Ссылка на оплату заказа — выбранным способом, если он был.
 *
 * Ручка одна — `/payments/init` (lib/checkout-pay, `paymentInitRequest`).
 * `provider` — когда покупатель выбирал; без него админка продолжит способом,
 * которым заказ уже начинали оплачивать, иначе возьмёт способ магазина по
 * умолчанию. `country` — страна покупателя, та же, по которой взят список
 * способов: способ, закрытый для неё, админка не выдаст (422); без страны
 * проверяет по правилу «остальных стран». Список способов (`GET /payments/providers`) здесь больше не
 * нужен: раньше пустой список — холодный кэш, медленный ответ — уводил в
 * старую `/payments/tbank/init`, то есть в Т-Банк мимо Продамуса магазина по
 * умолчанию (аудит B-10). Выбор способа на экране список по-прежнему решает.
 *
 * ПОДМЕНЫ НЕ БЫВАЕТ. Покупатель выбрал Продамус — ссылку Т-Банка он получить
 * не должен ни при каком раскладе. Админка ответила ссылкой другого способа
 * или не назвала способ вовсе — ссылку не отдаём, это `invalid` (422): кнопка
 * «Оплатить» предложит другой способ. Так бывает, если список в кэше пережил
 * выключение способа (см. lib/admik-payments).
 *
 * Сумму витрина не передаёт — её считает админка по заказу.
 */
export async function initPayment(
  request: Request,
  lang: string,
  number: string,
  accessToken: string,
  provider?: string,
  country?: string,
  /**
   * Вариант оплаты (пачка 11, `parseOption` в lib/pay-options): `id` уходит
   * полем `option`, а `provider` — тот, каким админка обещала его выдать
   * (`GET /payments/options`): им проверяется ссылка, как выбранный способ
   * раньше. Провайдер варианта неизвестен — проверки нет, способ решает админка.
   */
  option?: { id: string; provider?: string },
  /** Прежней ссылкой оплатить не вышло (`Оплатить заново`): админка выдаст другую сразу. */
  replaceLive = false,
): Promise<AdmikResult<AdmikPayment>> {
  const req = paymentInitRequest(paymentInitBody(request, lang, number, accessToken), provider, country, option?.id, replaceLive)
  const res = await admik<AdmikPayment>(req.path, { method: 'POST', body: req.body })
  const expected = option ? option.provider : provider
  if (res.ok && expected && res.data?.provider !== expected) {
    console.error(
      `[pay] заказ ${number}: просили ${expected}${option ? ` (вариант ${option.id})` : ''}, админка выдала ссылку способом ${typeof res.data?.provider === 'string' ? res.data.provider : '—'} — ссылку не отдаём`,
    )
    return { ok: false, status: 422, code: 'invalid' }
  }
  return res
}

/* ─── Деньги ───────────────────────────────────────────────────────────────
   Админка держит суммы в NUMERIC(14,2) и отдаёт их строками, чтобы не терять
   копейки на JSON-числах. Витрине нужно число в рублях — переводим здесь, на
   границе, один раз. */

export function money(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(String(v ?? '0'))
  return Number.isFinite(n) ? n : 0
}

/* ─── Позиции: slug витрины → id админки ───────────────────────────────────

   Корзина витрины знает slug и артикул, админка принимает только uuid товара
   или варианта. Перевод делает сервер: отдавать uuid-ы в браузер незачем, а
   принимать их из браузера нельзя — тогда в заказ можно подставить что угодно
   из каталога админки в обход витрины.

   Соответствие slug → uuid не меняется, пока товар не пересоздали, поэтому
   держим его в памяти процесса: без кэша каждый пересчёт корзины — это ещё
   по одному запросу на позицию. Остатки и цены здесь НЕ кэшируются: их
   считает `/cart/quote` при каждом обращении.

   Память — как у каталога на запросе покупательницы (lib/catalog-snapshot,
   `readLive`, пачка 9а8): соответствие моложе `REF_TTL_MS` берётся без
   запроса, старше — тоже сразу, а обновляется одним запросом в фоне; копии
   нет — обычное чтение; склейка, отрицательный кэш и память 404 — общие с
   каталогом правила. Раньше по истечении 10 минут каждый расчёт и заказ с
   этой позицией ждал админку сам: зависшая карточка в корзине давала 12 с и
   502 на каждый пересчёт, и ни склейки, ни прежнего соответствия при сбое.

   По копии соответствия «снято» не говорят (пачка 9а8 после ревью, Р-1), а
   заказ по ней оформляют, только когда свежее чтение не удалось (повторное
   ревью, П-1): правила — lib/item-refs (`resolveWith`, `staleRefused`). */

const REF_TTL_MS = 10 * 60 * 1000
/** Окно памяти 404 — то же, что у каталога (мелочь 4 ревью): минута, но не дольше срока кэша каталога. */
const REF_GONE_MS = goneWindow(catalogTtl(process.env.ADMIK_CATALOG_TTL))
/** Повтор после быстрого сбоя — с коротким ожиданием, как у каталога. */
const REF_RETRY_TIMEOUT_MS = 4_000
// Одна на процесс, а не на копию модуля: ручки расчёта и заказа собраны в
// разные чанки (lib/process-state, пачка 9а7).
const refs = processState('admik.ref-reads', () => new ReadLog())

/**
 * Места фоновых обновлений — одни на процесс для каталога, реквизитов и
 * соответствий slug → uuid (lib/catalog-snapshot, `Lanes`, пачка 9а8 после
 * ревью): не больше 8 обновлений к админке одновременно и ещё 2 места —
 * только первоочередным (список, реквизиты, лента; П-2 повторного ревью).
 */
const lanes = processState('admik.refresh-lanes', () => new Lanes())

/**
 * Соответствие slug → uuid. `fresh` — сначала свежее: копия старше срока ждёт
 * обновления не дольше `REF_WAIT_MS` (`readFresh`); свежее не удалось — копия.
 * Копия — всегда с пометкой `stale` (lib/item-refs, `refOf`): по ней не
 * говорят «снято», а отказ админки по её строке — «повторите».
 *
 * Отказ различаем: «такого товара в админке нет» (404) и «админка не
 * ответила» — разные беды. Из первой следует «позиция больше не продаётся»,
 * из второй — «попробуйте ещё раз», и путать их нельзя.
 */
async function productRef(slug: string, fresh: boolean): Promise<RefGot> {
  const path = `/products/${encodeURIComponent(slug)}`
  const ask = (retry: null | 'same' | 'short') =>
    admik<unknown>(path, retry === null ? {} : { timeoutMs: REF_RETRY_TIMEOUT_MS })
  const got = fresh
    ? await readFresh(refs, path, ask, { youngMs: REF_TTL_MS, waitMs: REF_WAIT_MS, goneMs: REF_GONE_MS })
    : await readLive(refs, path, ask, { youngMs: REF_TTL_MS, goneMs: REF_GONE_MS, lanes })
  return refOf(got)
}

export type { AdmikLine }

export type ResolveResult =
  | { ok: true; lines: AdmikLine[]; stale: string[] }
  | { ok: false; code: ApiErrorCode; slugs: string[]; retryAfter?: number }

/**
 * Разворачивает позиции витрины в позиции админки (правила — lib/item-refs,
 * `resolveWith`). `fresh` — заказ: сначала свежее соответствие, не удалось — копия.
 */
export async function resolveItems(
  items: CheckoutItem[],
  /** Каталог витрины — тот же, что показан покупателю (см. `getCatalog`). */
  catalog: Product[],
  opts: { fresh?: boolean } = {},
): Promise<ResolveResult> {
  const got = await resolveWith(
    items,
    (slug) => catalog.find((p) => p.slug === slug)?.variants.length ?? 0,
    productRef,
    opts,
  )
  return got.ok ? got : { ...got, code: got.code as ApiErrorCode }
}

/**
 * Позиции не развернулись → ответ ручки: снятые позиции — 422 с их slug,
 * лимит ключа (`rate`) — 429 со сроком, прочие беды связи — 502.
 */
export function resolveFail(refs: Extract<ResolveResult, { ok: false }>): Response {
  if (refs.code === 'rate') return errJson('rate', 429, undefined, refs.retryAfter)
  return errJson(refs.code, refs.code === 'unavailable' ? 422 : 502, refs.slugs)
}

/* ─── Ответы ручек витрины ─────────────────────────────────────────────────
   Один формат на все ручки: успех — `{ data }`, отказ — `{ error: <код> }`.
   Текст ошибки витрина подставляет сама из своего словаря, поэтому сообщений
   админки здесь нет. */

export function okJson(data: unknown, status = 200): Response {
  return Response.json({ data }, { status })
}

export function errJson(
  code: ApiErrorCode,
  status: number,
  slugs?: string[],
  /** Для `busy`: через сколько секунд можно сменить способ оплаты; для `rate` — повторить запрос. */
  retryAfter?: number,
  /** Для `promo`: почему админка не приняла промокод. */
  promoReason?: PromoReason,
  /** Для `invalid`: какое поле формы не приняла админка (аудит A-20). */
  field?: 'email',
): Response {
  // «Не настроено» — всегда 501: это незаполненное окружение витрины, а не
  // отказ админки и не ошибка запроса. Иначе один и тот же случай приходил бы
  // в браузер то с 501, то с 502 — в зависимости от того, на каком шаге
  // выяснилось, что ходить некуда.
  return Response.json(
    {
      error: code,
      ...(slugs?.length ? { slugs } : {}),
      ...(retryAfter ? { retryAfter } : {}),
      ...(promoReason ? { promoReason } : {}),
      ...(field ? { field } : {}),
    },
    {
      status: code === 'not-configured' ? 501 : status,
      ...(retryAfter ? { headers: { 'Retry-After': String(retryAfter) } } : {}),
    },
  )
}

/**
 * Отказ админки → отказ витрины тем же кодом состояния. У `rate` (429) срок
 * админки идёт дальше — заголовком `Retry-After` и полем `retryAfter`:
 * покупатель видит «повторите через N с», а не «магазин не ответил».
 */
export function failJson(
  res: { status: number; code: ApiErrorCode; retryAfter?: number },
  override?: Partial<Record<ApiErrorCode, ApiErrorCode>>,
): Response {
  const code = override?.[res.code] ?? res.code
  return errJson(code, res.status, undefined, code === 'rate' ? res.retryAfter : undefined)
}

/**
 * Лимит по IP покупателя (lib/rate-limit, аудит D-01) — первой строкой ручки:
 * `const over = overLimit(request, 'cities'); if (over) return over`.
 * Бюджет кончился — 429 `rate` с `Retry-After`, до админки запрос не доходит;
 * иначе `null`. В журнал — только первый отказ окна: бот, который долбит
 * ручку, засыпал бы журнал так же, как раньше выжигал ключ.
 */
export function overLimit(request: Request, route: LimitRoute): Response | null {
  const ip = clientIp(request.headers)
  const verdict = limiter().hit(route, ip)
  if (verdict.ok) return null
  if (verdict.first) {
    const b = BUDGETS[route]
    console.warn(
      `[limit] ${route}: ${ip} — больше ${b.limit} за ${b.windowMs / 1000} с, отказываем до конца окна (${verdict.retryAfter} с)`,
    )
  }
  return errJson('rate', 429, undefined, verdict.retryAfter)
}

/**
 * Общий бюджет справочника СДЭК (lib/rate-limit, `sharedLimiter`) — в
 * загрузчике кэша, прямо перед обращением к админке: считаются только
 * промахи. Бюджет кончился — отказ `rate` со сроком до конца окна, в админку
 * запрос не идёт и в кэш не попадает; иначе `null`. В журнал — первый отказ
 * окна.
 */
export function overShared(route: SharedRoute): AdmikResult<never> | null {
  const verdict = sharedLimiter().hit(route, SHARED_KEY)
  if (verdict.ok) return null
  if (verdict.first) {
    console.warn(
      `[limit] ${route}: общий бюджет витрины со всех адресов исчерпан, до конца окна (${verdict.retryAfter} с) — 429 без обращения к админке`,
    )
  }
  return { ok: false, status: 429, code: 'rate', retryAfter: verdict.retryAfter }
}

/** Тело запроса. Невалидный JSON — ошибка витрины, а не покупателя. */
export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const v: unknown = await request.json()
    return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/* ─── Разбор того, что пришло из браузера ──────────────────────────────────
   Браузеру не доверяем: строки обрезаем по длинам, на которые рассчитаны
   схемы админки. Позиции разбирает lib/checkout-items (`parseItems`): там их
   правило проверяется тестом. */

export function str(raw: unknown, max: number): string | undefined {
  if (typeof raw !== 'string') return undefined
  const v = raw.trim().slice(0, max)
  return v || undefined
}

/**
 * Выбор доставки из тела запроса.
 *
 * `null` означает «отправлять нечего»: либо выбор ещё не сделан, либо он
 * неполон. Для расчёта корзины это нормальное состояние — покупатель ещё
 * вводит город, и доставка в итоге пока не участвует. Ручка заказа такой
 * выбор не принимает и проверяет его отдельно.
 *
 * Код города не доверяем как число «потому что пришло»: он идёт в расчёт
 * СДЭК, а не в цену, но мусор в нём даёт 400 от админки вместо расчёта.
 */
export function parseDelivery(raw: unknown): DeliveryChoice | null {
  if (typeof raw !== 'object' || raw === null) return null
  const d = raw as Record<string, unknown>
  const type = d.type === 'courier' || d.type === 'pvz' ? d.type : null
  if (!type) return null

  const cityCodeRaw = Math.trunc(Number(d.cityCode))
  const choice: DeliveryChoice = {
    type,
    city: str(d.city, 200),
    cityCode: Number.isFinite(cityCodeRaw) && cityCodeRaw > 0 ? cityCodeRaw : undefined,
    address: str(d.address, 500),
    pvzCode: str(d.pvzCode, 64),
  }
  // Пункт выдачи без кода — это ещё не выбор: админка такой запрос отвергнет
  // схемой, а покупателю нужен не отказ, а строка «выберите пункт выдачи».
  if (type === 'pvz' && !choice.pvzCode) return null
  return choice
}
