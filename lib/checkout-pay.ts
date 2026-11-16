/**
 * Онлайн-оплата на витрине: правила без React и без сети — что значит признак
 * возврата из эквайринга, как читать отказы админки, куда просить ссылку и
 * что писать покупателю на «заказ принят» и на странице заказа; там же —
 * промокод: какой код уходит в админку и что писать под полем по её ответу.
 * Правило проверяется тестом (`checkout-pay.test.ts`, `checkout-promo.test.ts`),
 * а не глазами.
 *
 * Импорты здесь только типовые: файл исполняет `node --test` без сборки, и
 * его же берут браузерные компоненты и серверные ручки.
 */

import type { ApiErrorCode, CheckoutItem, CountryProviders, DeliveryChoice, PaymentProviders, Quote } from './checkout'
import type { DeliveryLine } from './checkout-delivery'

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
 * Дольше суток срок не бывает: ссылка Продамуса живёт около часа, и больший
 * срок — ошибка или мусор в ответе. Покупателю незачем читать «сменить способ
 * можно через 40 000 мин».
 */
export const RETRY_AFTER_MAX = 86_400

/** Срок в секундах → не меньше секунды и не дольше суток; не срок — `null`. */
function clampRetry(sec: number): number | null {
  return Number.isFinite(sec) && sec > 0 ? Math.min(Math.ceil(sec), RETRY_AFTER_MAX) : null
}

/**
 * `Retry-After` из ответа админки, в секундах. Админка шлёт число, но по
 * стандарту там бывает и дата — понимаем обе формы. Срока нет, он в прошлом
 * или ноль — `null`: ждать нечего, и это обычный конфликт. Больше суток —
 * сутки (`RETRY_AFTER_MAX`).
 */
export function retryAfterSeconds(header: string | null | undefined, now = Date.now()): number | null {
  const v = header?.trim()
  if (!v) return null
  if (/^-?\d+$/.test(v)) return clampRetry(Number(v))
  const at = Date.parse(v)
  if (Number.isNaN(at)) return null
  return clampRetry((at - now) / 1000)
}

/** Секунды → минуты для покупателя: вверх и не меньше одной, как считает админка. */
export function waitMinutes(sec: number): number {
  return Math.max(1, Math.ceil(sec / 60))
}

/** Срок не назван — «около часа»: столько живёт ссылка Продамуса. */
const BUSY_DEFAULT_MIN = 60

/* ─── «Слишком много запросов» ─────────────────────────────────────────── */

/**
 * Срок, если отказ «слишком много запросов» (`rate`, 429) его не назвал:
 * окно лимита ключа витрины в админке — минута.
 */
export const RATE_WAIT_DEFAULT = 60

/**
 * Через сколько секунд повторить запрос, отвергнутый админкой. У 429 срок
 * есть всегда: из `Retry-After`, а без него — минута (аудит D-02: раньше он
 * терялся, и покупатель читал «магазин не ответил»). У остальных отказов —
 * только названный админкой (409 при живой ссылке Продамуса).
 */
export function refusalRetryAfter(
  status: number,
  header: string | null | undefined,
  now = Date.now(),
): number | null {
  return retryAfterSeconds(header, now) ?? (status === 429 ? RATE_WAIT_DEFAULT : null)
}

/** Срок из ответа ручки витрины с `rate` (поле `retryAfter`); не назван — минута. */
export function rateWait(payload: unknown): number {
  const v = (typeof payload === 'object' && payload !== null ? payload : {}) as { retryAfter?: unknown }
  return (typeof v.retryAfter === 'number' ? clampRetry(v.retryAfter) : null) ?? RATE_WAIT_DEFAULT
}

/**
 * Отказ ручки витрины «слишком много запросов» (`rate`, 429) → через сколько
 * секунд повторить; другой отказ или не отказ — `undefined`. Нужен там, где
 * отказ иначе читался бы как «магазин не ответил»: проверка промокода в
 * корзине писала его на 429 (аудит D-02).
 */
export function rateRefusal(payload: unknown): number | undefined {
  const v = (typeof payload === 'object' && payload !== null ? payload : {}) as { error?: unknown }
  return v.error === 'rate' ? rateWait(payload) : undefined
}

/**
 * Отказ ручки расчёта «сняты с продажи» (`unavailable`, 422: позиции нет в
 * каталоге витрины, A-11) → slug-и снятых позиций, не названы — пустой
 * список; другой отказ или не отказ — `undefined`. Проверка промокода в
 * корзине писала на него «магазин не ответил» и звала повторить, а повтор
 * не поможет: позицию надо убрать (пачка 9б).
 */
export function goneRefusal(payload: unknown): string[] | undefined {
  const v = (typeof payload === 'object' && payload !== null ? payload : {}) as {
    error?: unknown
    slugs?: unknown
  }
  if (v.error !== 'unavailable') return undefined
  return Array.isArray(v.slugs) ? v.slugs.filter((s): s is string => typeof s === 'string') : []
}

/**
 * Срок словами: меньше минуты — секундами («40 с»), дальше — минутами вверх
 * («9 мин»). `units` — `checkout.wait` из lib/content на языке витрины.
 */
export function waitFor(sec: number, units: { sec: string; min: string }): string {
  return sec < 60 ? units.sec.replace('{n}', String(sec)) : units.min.replace('{n}', String(waitMinutes(sec)))
}

/* ─── Отказ в заказе ───────────────────────────────────────────────────── */

/**
 * Почему админка не приняла промокод при создании заказа (`promoReason`,
 * docs/21 §2 админки). Текст покупателю витрина пишет сама, на его языке.
 */
export const PROMO_REASONS = [
  'not_found',
  'inactive',
  'not_started',
  'expired',
  'below_min_total',
  'below_min_qty',
  'usage_limit_reached',
  'per_customer_limit_reached',
  'invalid_kind',
] as const
export type PromoReason = (typeof PROMO_REASONS)[number]

/**
 * Вид принятого промокода (`promo.kind` расчёта, docs/21 §2 админки, с
 * 04.11.2026): процент, сумма, бесплатная доставка, «N по цене M». Админка
 * отдаёт его и при `applied: false`, когда код принят, но эффекта в этом
 * расчёте нет, — по нему витрина и говорит, почему скидки нет (аудит A-08 Б).
 */
export const PROMO_KINDS = ['percent', 'fixed', 'free_delivery', 'bogo'] as const
export type PromoKind = (typeof PROMO_KINDS)[number]

/** Вид промокода из ответа админки; незнакомый, `null`, не строка — `null` (вида нет). */
export function promoKindOf(raw: unknown): PromoKind | null {
  return PROMO_KINDS.find((k) => k === raw) ?? null
}

/* ─── Отказ на оформлении: что рядом с ним ─────────────────────────────── */

/**
 * Отказы, где текст зовёт написать магазину: повтор не поможет, нужен человек.
 * `upstream` здесь же: магазин не отвечает, и повтора может не хватить, а
 * страница заказа при том же сбое контакты уже показывает.
 */
const NOTICE_CONTACTS: ReadonlySet<ApiErrorCode> = new Set<ApiErrorCode>([
  'upstream',
  'invalid',
  'bad-request',
  'not-configured',
  'country',
  'nothing-to-pay',
  'payments-off',
  'no-delivery',
])

/**
 * Что дать покупательнице рядом с отказом на оформлении (поиск тупиков 09.11).
 * Кнопка стоит внизу сводки, а контакты и «Вернуться в корзину» — в подвале и в
 * начале страницы: «напишите нам» и «уберите в корзине» на телефоне вели в никуда.
 *
 * - `contacts` — текст зовёт написать или магазин не отвечает (`NOTICE_CONTACTS`), или доставка не считается;
 * - `cart` — нет в наличии, снято с продажи или магазин не подтвердил названные
 *   позиции (`named`): их убирают в корзине.
 *
 * Отказ отправки важнее расчёта, как и в тексте над кнопкой.
 */
export function noticeHelp(args: {
  send: ApiErrorCode | null
  quote: ApiErrorCode | null
  deliveryUnknown: boolean
  /** Расчёт: не все позиции в наличии (`fulfillable: false`). */
  outOfStock: boolean
  named: boolean
}): { contacts: boolean; cart: boolean } {
  const code = args.send ?? args.quote
  return {
    contacts: (code !== null && NOTICE_CONTACTS.has(code)) || (code === null && args.deliveryUnknown),
    cart:
      code === 'no-stock' ||
      code === 'unavailable' ||
      (code === 'upstream' && args.named) ||
      (code === null && args.outOfStock),
  }
}

/**
 * Что мешает оформить по расчёту на текущий выбор (пачка 16): позиции сверх
 * остатка — `stock`; доставку не посчитали, потому что заказ не проходит по
 * весу или размеру одной посылки СДЭК, — `delivery-limit`; другой сбой
 * доставки — `delivery`; ничего — `null`.
 *
 * Остаток — раньше доставки. Тестировщик положил 99 шт. при остатке 25:
 * СДЭК не взял такую посылку, и над кнопкой стояло «доставку рассчитать не
 * удалось» для любого города, а «осталось 25» не было видно вовсе. Уменьшит
 * количество до остатка — и доставка, скорее всего, посчитается.
 */
export type QuoteBlock = 'stock' | 'delivery-limit' | 'delivery' | null

export function quoteBlock(quote: Pick<Quote, 'fulfillable'> | null, line: DeliveryLine): QuoteBlock {
  if (quote && !quote.fulfillable) return 'stock'
  if (line.kind !== 'unknown') return null
  return line.reason === 'package_limit' ? 'delivery-limit' : 'delivery'
}

/* ─── Промокод ─────────────────────────────────────────────────────────── */

/**
 * Промокоды знает только админка. Своего списка у витрины нет: раньше корзина
 * сверяла код с двумя демонстрационными (GLASS10, OWM20) и сама считала по
 * ним скидку, а настоящий код из админки отвергала — и наоборот, «скидку»
 * по демонстрационному админка при оформлении не признавала (аудит A-09,
 * E-20). Теперь код проверяет расчёт админки (`/cart/quote`), и под полем
 * пишется то, что он ответил.
 */

/** Длиннее кода в админке не бывает (`promoCodeSchema`: 1–64 знака после обрезки пробелов). */
export const PROMO_MAX = 64

/**
 * Код, который уходит в админку: как ввёл покупатель, без пробелов по краям.
 *
 * Регистр не меняем (аудит A-10). Колонка `promo_codes.code` в админке —
 * `citext`, и `summer15` она находит по `SUMMER15` сама. Перевод в верхний
 * регистр на витрине ей не нужен, а код не латиницей мог и испортить: `citext`
 * сравнивает через `lower()` по локали базы, а JS — по своим правилам.
 */
export function promoInputCode(raw: string): string {
  return raw.trim().slice(0, PROMO_MAX)
}

/** Промокод из хранилища корзины: любой непустой код, а не только знакомый витрине. */
export function storedPromo(raw: unknown): string | null {
  return typeof raw === 'string' ? promoInputCode(raw) || null : null
}

/** Один ли это код — так, как сравнивает админка: без учёта регистра и пробелов по краям. */
export function samePromo(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

/**
 * В поле не тот код, что применён: набран новый или стёрт прежний, а
 * «Применить» не нажато. Заказ в это время не отправляется — иначе он ушёл
 * бы молча с прежним кодом или без только что набранного (аудит A-07).
 */
export function promoPending(input: string, applied: string): boolean {
  return !samePromo(input, applied)
}

/** Пауза перед расчётом корзины с промокодом: «+» три раза подряд — один расчёт. */
export const CART_QUOTE_PAUSE_MS = 350
/** Пауза перед расчётом корзины без промокода — он нужен только ради остатка. */
export const CART_STOCK_PAUSE_MS = 1000

/**
 * Через сколько миллисекунд после последней правки корзина спрашивает расчёт
 * (проверка регрессий пачки 16). С промокодом — коротко: покупательница ждёт
 * скидку. Без кода расчёт идёт ради остатка, а лимит расчётов по IP (40 в
 * минуту) общий с оформлением: при паузе 350 мс медленные «+» (шаг 450 мс)
 * давали по расчёту на нажатие, и после 30 нажатий оформление отвечало
 * «слишком много запросов». С паузой длиннее шага нажатий — один расчёт.
 */
export function cartQuotePause(promo: string | null): number {
  return promo?.trim() ? CART_QUOTE_PAUSE_MS : CART_STOCK_PAUSE_MS
}

/**
 * Код, набранный в корзине, когда покупатель уходит на оформление, не нажав
 * «Применить», — его и применить при переходе; `null` — менять нечего.
 *
 * Раньше такой код пропадал молча: на оформлении стоял прежний (П4, З-4).
 * Теперь он применяется, и что о нём ответила админка, видно уже на
 * оформлении — с причиной отказа и «Убрать». Пустое поле применённый код не
 * снимает: снимают его «Применить» на стёртом поле или «Убрать», а не уход со
 * страницы. Действующий код (`view`, `promoSwap`) уход со страницы тоже не
 * вытесняет: на заказ один промокод (пачка 16).
 */
export function promoToCarry(input: string, applied: string | null, view?: PromoView): string | null {
  const code = promoInputCode(input)
  if (!code || samePromo(code, applied ?? '')) return null
  // Действующий код переход не вытесняет (пачка 16, ревью): на заказ один
  // промокод, и заменить его можно только явно — «Применить … вместо него».
  return view && promoSwap(code, applied ?? '', view) ? null : code
}

/**
 * «Применить» (кнопка или Enter): код из поля → применённый код и что
 * остаётся в поле.
 *
 * Поле не пустеет — в нём применённый код, как на оформлении. Раньше корзина
 * очищала поле после «Применить», а «Применить» на пустом поле снимает код, и
 * второй клик, двойной клик или второй Enter молча снимали только что
 * применённый промокод (П3, З-2). Теперь повтор — тот же код, а снимает его
 * пустое поле, только если его стёр сам покупатель, или «Убрать».
 */
export function promoApply(input: string): { promo: string | null; field: string } {
  const promo = storedPromo(input)
  return { promo, field: promo ?? '' }
}

/**
 * Код, который уходит в расчёт оформления.
 *
 * Отверг админка код при создании заказа (`refusal` — причина или `null`,
 * если не названа; `undefined` — отказа не было) — в расчёт он больше не
 * идёт. Расчёт считает без почты покупателя и код «один на покупателя»
 * пропускает: рядом с «вы уже воспользовались этим промокодом» стояли скидка
 * и итог с ней (П4, З-1). Без кода итог — тот, с которым заказ уйдёт после
 * «Убрать», и посчитан он админкой, а не вычтен витриной.
 */
export function quotePromo(applied: string, refusal: PromoReason | null | undefined): string {
  return refusal === undefined ? applied : ''
}

/** Причина отказа промокода из ответа админки; незнакомая — `null` (общий текст). */
export function promoReasonOf(raw: unknown): PromoReason | null {
  return PROMO_REASONS.find((r) => r === raw) ?? null
}

/** Доставка в расчёте — для промокода «бесплатная доставка» (`promoView`). */
export type PromoDelivery = 'none' | 'failed' | 'calculated'

/**
 * Посчитана ли доставка в расчёте: `chosen` — назначение выбрано (город из
 * подсказки, для пункта выдачи — и пункт), `quote` — расчёт ровно на этот
 * выбор. По `delivery.calculated` админки (с 05.11.2026): стоимость посчитана
 * или нет. Раньше судили по `available`, и «город выбран, СДЭК не ответил»
 * давало «применится после выбора города», а «СДЭК выключен, стоимость не
 * считали» — «доставка и так бесплатна» (пачка 9а+). Поля нет — админка
 * старее, и судим, как раньше, по `available`.
 */
export function promoDelivery(quote: Pick<Quote, 'delivery'> | null, chosen: boolean): PromoDelivery {
  if (!quote || !chosen) return 'none'
  return (quote.delivery.calculated ?? quote.delivery.available) ? 'calculated' : 'failed'
}

/** Что из расчёта админки нужно промокоду. */
export type PromoQuote = Pick<Quote, 'promo' | 'discountTotal'>

/**
 * Что писать под полем промокода.
 *
 * - `applied` — админка применила код: её написание кода и её скидка.
 * - Код принят (`reason: null`), но эффекта в этом расчёте нет — почему, по
 *   виду кода (`promo.kind`, аудит A-08 Б). Раньше на всё это писалось одно
 *   «скидка появится, когда выберете доставку», а до 04.11 и «Такого
 *   промокода нет»:
 *   - `freeLater` — бесплатная доставка, а доставки в расчёте ещё нет:
 *     админка считает её применённой, только когда доставка платная, —
 *     «применится после выбора города»;
 *   - `freePending` — бесплатная доставка, город выбран, а стоимость не
 *     посчитана (СДЭК не ответил или выключен) — «применится, когда доставка
 *     будет посчитана», а не «после выбора города» (пачка 9а+);
 *   - `freeAnyway` — бесплатная доставка, доставка посчитана и бесплатна и
 *     без кода (порог) — «доставка и так бесплатна»;
 *   - `noEffect` — процент, сумма или «N по цене M» не дали скидки: код на
 *     другие товары или категории — «к этим товарам не действует»;
 *   - `later` и `noGain` — вида админка не назвала (старее 04.11): как
 *     раньше, «скидка появится с доставкой» и, когда доставка уже в расчёте,
 *     «действует, но скидки не даёт».
 * - `refused` — отказ; `reason` — почему, `null` — причина не названа или
 *   незнакома. Неизвестный код расчёт админки называет `inactive`, заказ —
 *   `not_found`.
 * - `checking` — расчёта на этот код ещё нет, `failed` — он не удался.
 *
 * `quote` — расчёт на этот же код: свежий или прежний, пока считается новый
 * (иначе каждое «+» в корзине мигало бы «Считаем…» под полем). `refusal` —
 * причина, по которой админка не приняла заказ с этим кодом (`promoReason`);
 * `undefined` — такого отказа не было. Она важнее расчёта: расчёт идёт без
 * почты покупателя, и код «один на покупателя» пропускает, а заказ — нет.
 */
export type PromoView =
  | { kind: 'none' }
  | { kind: 'checking' }
  | { kind: 'failed' }
  | { kind: 'applied'; code: string; discount: number }
  | { kind: 'freeLater' }
  | { kind: 'freePending' }
  | { kind: 'freeAnyway' }
  | { kind: 'noEffect' }
  | { kind: 'later' }
  | { kind: 'noGain' }
  | { kind: 'manager' }
  | { kind: 'refused'; reason: PromoReason | null }

export function promoView(args: {
  applied: string
  quote: PromoQuote | null
  failed: boolean
  refusal?: PromoReason | null
  /**
   * Доставка в этом расчёте (`promoDelivery`): `none` — назначение не выбрано
   * (в корзине — всегда: она доставку не считает), `failed` — выбрано, а
   * стоимость не посчитана, `calculated` — посчитана.
   */
  delivery?: PromoDelivery
  /**
   * Заказ через менеджера: поля города на экране нет, и «применится после выбора
   * города» обещало то, чего сделать нельзя (ревью, мелочь 1). Код уходит в заявке.
   */
  manager?: boolean
}): PromoView {
  const { applied, quote } = args
  if (!applied.trim()) return { kind: 'none' }
  if (args.refusal !== undefined) return { kind: 'refused', reason: args.refusal }
  if (quote) {
    if (quote.promo.applied) {
      return { kind: 'applied', code: quote.promo.code ?? applied, discount: quote.discountTotal }
    }
    if (quote.promo.reason !== null) return { kind: 'refused', reason: promoReasonOf(quote.promo.reason) }
    if (args.manager) return { kind: 'manager' }
    switch (quote.promo.kind) {
      case 'free_delivery':
        return args.delivery === 'calculated'
          ? { kind: 'freeAnyway' }
          : args.delivery === 'failed'
            ? { kind: 'freePending' }
            : { kind: 'freeLater' }
      case 'percent':
      case 'fixed':
      case 'bogo':
        return { kind: 'noEffect' }
      default:
        return args.delivery === 'calculated' ? { kind: 'noGain' } : { kind: 'later' }
    }
  }
  return args.failed ? { kind: 'failed' } : { kind: 'checking' }
}

/** Код действует на заказ: скидка есть или будет (бесплатная доставка, вид без эффекта до доставки). */
const PROMO_HOLDS: ReadonlySet<PromoView['kind']> = new Set<PromoView['kind']>([
  'applied',
  'freeLater',
  'freePending',
  'freeAnyway',
  'later',
  'manager',
])

/**
 * «Применить» с другим кодом поверх действующего (пачка 16): на заказ
 * действует один промокод, коды не складываются. Возвращает код, который
 * сейчас действует, — его называем и спрашиваем, заменить ли; `null` —
 * менять без вопроса: поле пустое (снимает код), тот же код, прежнего нет,
 * его отвергли, он не проверен или ничего не даёт этому заказу.
 *
 * Раньше второй код молча вытеснял первый, и тестировщик решил, что промокоды
 * должны складываться («Суммируемая» в админке ничего не делала, её убирают).
 */
export function promoSwap(input: string, applied: string, view: PromoView): string | null {
  const next = promoInputCode(input)
  if (!next || !applied.trim() || samePromo(next, applied)) return null
  if (!PROMO_HOLDS.has(view.kind)) return null
  return view.kind === 'applied' ? view.code : applied.trim()
}

/** Позиция, из-за которой отказ: `index` — номер в `items` запроса, с нуля. */
export type RefusalIssue = { index: number; code: string }

/**
 * Отказ админки в заказе — то, что витрина из него берёт. С 04.11.2026
 * (пачка 1г админки) кроме `code` и `message` в нём есть машинная причина
 * `reason`, позиции `issues` и причина промокода `promoReason` (docs/21 §2).
 * Старая админка отдаёт только `code` и `message`.
 */
export type RefusalDetail = {
  code?: string
  message?: string
  reason?: string
  issues?: RefusalIssue[]
  promoReason?: PromoReason
  /** Причина отказа в варианте оплаты (`422 option_unavailable`). */
  refusal?: unknown
}

/**
 * Тело `error` из ответа админки → `RefusalDetail`. Чему верить нельзя, то
 * отбрасывается: позиция без целого неотрицательного номера, причина
 * промокода не из контракта, поле не той формы.
 */
export function readRefusal(raw: unknown): RefusalDetail {
  if (typeof raw !== 'object' || raw === null) return {}
  const e = raw as Record<string, unknown>
  const out: RefusalDetail = {}
  if (typeof e.code === 'string') out.code = e.code
  if (typeof e.message === 'string') out.message = e.message
  if (typeof e.reason === 'string') out.reason = e.reason
  if (Array.isArray(e.issues)) {
    const issues = e.issues.flatMap((i: unknown): RefusalIssue[] => {
      const r = (typeof i === 'object' && i !== null ? i : {}) as { index?: unknown; code?: unknown }
      return Number.isInteger(r.index) && (r.index as number) >= 0
        ? [{ index: r.index as number, code: typeof r.code === 'string' ? r.code : '' }]
        : []
    })
    if (issues.length) out.issues = issues
  }
  const promo = PROMO_REASONS.find((r) => r === e.promoReason)
  if (promo) out.promoReason = promo
  if (typeof e.refusal === 'object' && e.refusal !== null) out.refusal = e.refusal
  return out
}

/** Машинная причина отказа (`reason`) → код витрины. */
const REFUSAL_REASONS: Record<string, ApiErrorCode> = {
  out_of_stock: 'no-stock',
  invalid_item: 'unavailable',
  invalid_promo: 'promo',
  delivery_unavailable: 'no-delivery',
  payments_disabled: 'payments-off',
  nothing_to_pay: 'nothing-to-pay',
}

/**
 * Отказ админки в заказе (409, 422) → код, который витрина переводит сама.
 *
 * Сначала — машинная причина `reason` (с 04.11.2026, docs/21 §2): «решать по
 * `reason`, а не по тексту». Её нет (админка старее) или она незнакома —
 * причину узнаём по тексту, как раньше: админка пишет его только по-русски, а
 * витрина говорит ещё по-английски и по-арабски.
 *
 * Порядок проверок текста важен: «Сумма заказа меньше минимальной для этого
 * промокода» — про промокод, а не про нулевой итог, а «Недостаточно единиц
 * товара для этого промокода» — тоже про промокод, а не про позицию.
 * Незнакомая причина — общий отказ (`invalid`).
 */
export function orderRefusal(detail: RefusalDetail | undefined): ApiErrorCode {
  const byReason = detail?.reason ? REFUSAL_REASONS[detail.reason] : undefined
  if (byReason) return byReason
  const code = detail?.code ?? ''
  const text = detail?.message ?? ''
  if (code === 'nothing_to_pay' || /онлайн нечего/i.test(text)) return 'nothing-to-pay'
  if (code === 'payments_disabled' || /онлайн-оплата недоступна|платежей отключ/i.test(text)) return 'payments-off'
  if (code === 'invalid_promo' || /промокод/i.test(text)) return 'promo'
  if (code === 'delivery_unavailable' || code === 'delivery_calc_failed' || /доставк/i.test(text)) return 'no-delivery'
  if (code === 'invalid_item' || /товар|позиция недоступна/i.test(text)) return 'unavailable'
  return 'invalid'
}

/**
 * Отказ схемы админки (400) по почте покупателя → поле `email` формы.
 *
 * Проверка почты на витрине та же, что у админки (`validEmail`), и сюда
 * доходить не должно. Но разъедутся они снова (обновят zod в админке) —
 * покупатель увидит отказ под полем почты, а не общее «проверьте контакты и
 * адрес» (аудит A-20). Причину 400 админка машинным кодом не называет, только
 * текстом первой ошибки схемы: у zod без перевода это «Invalid email address».
 */
export function refusalField(status: number, detail: Pick<RefusalDetail, 'message'> | undefined): 'email' | null {
  return status === 400 && /\bemail\b|почт/i.test(detail?.message ?? '') ? 'email' : null
}

/**
 * Позиции отказа (`issues[].index` — номер в `items` запроса) → slug-и
 * товаров корзины, чтобы назвать их покупателю: «Нет в наличии: …». Номер вне
 * корзины пропускается; один товар двумя вариантами назван один раз.
 */
export function refusalSlugs(
  detail: Pick<RefusalDetail, 'issues'> | undefined,
  items: readonly { slug: string }[],
): string[] {
  const slugs = (detail?.issues ?? []).flatMap((i) => (items[i.index] ? [items[i.index].slug] : []))
  return [...new Set(slugs)]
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

/**
 * Какой способ отмечен у кнопки «Оплатить», когда она появилась.
 *
 * Банк только что отказал (`refused`) — отмечен другой способ: тот, которым
 * отказали, скорее всего откажет снова, а выбор и есть ради смены способа.
 * Другого нет — тот же. Отказа не было — способ, которым заказ уже начинали
 * оплачивать (`current`), если магазин его ещё предлагает, иначе способ
 * магазина по умолчанию.
 */
export function payStartProvider(list: PaymentProviders, current: string | null, refused: boolean): string {
  if (refused && current) {
    const other = list.providers.filter((p) => p !== current)
    if (other.length) return list.default && other.includes(list.default) ? list.default : other[0]
  }
  return pickProvider(list, current ?? '')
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
 *
 * `option` — вариант оплаты, выбранный покупательницей (пачка 11: `card_rub`,
 * `card_usd`, `card_eur`; lib/pay-options). С ним провайдера решает админка, и
 * `provider` не уходит: способ и валюту назначает вариант. Нет поля — как
 * раньше, рубли.
 */
export function paymentInitRequest(
  base: Record<string, string>,
  provider?: string,
  country?: string,
  option?: string,
  /** Покупательница подтвердила: прежней ссылкой оплатить не вышло, нужна другая сейчас. */
  replaceLive = false,
): { path: '/payments/init'; body: Record<string, string | boolean> } {
  return {
    path: '/payments/init',
    body: {
      ...base,
      ...(option ? { option } : provider ? { provider } : {}),
      ...(country ? { country } : {}),
      ...(replaceLive ? { replaceLive: true } : {}),
    },
  }
}

/**
 * Тело заказа для `POST /orders` админки. `country` — та же страна, по которой
 * взят список способов: админка хранит её в заказе (docs/21 §2, №40) и отдаёт в
 * `GET /orders/:number`, и страница заказа знает её на любом устройстве, а не
 * только в браузере, где заказ оформляли. Админка старее поле отбрасывает.
 */
export function orderRequestBody<I, C, D, M extends string>(args: {
  items: I
  customer: C
  delivery: D
  paymentMethod: M
  promoCode?: string
  comment?: string
  country: string
}): { items: I; customer: C; delivery: D; paymentMethod: M; country: string; promoCode?: string; comment?: string } {
  const { promoCode, comment, ...rest } = args
  return { ...rest, ...(promoCode ? { promoCode } : {}), ...(comment ? { comment } : {}) }
}

/**
 * Ссылка на оплату из ответа админки → адрес, куда можно увести покупателя,
 * или `null`.
 *
 * Только `https:`. Ссылка уходит прямо в `location.assign`, и `javascript:`
 * в ней исполнился бы на нашем сайте, `data:` нарисовал бы чужую страницу, а
 * `http:` отдал бы ввод карты любому в сети по пути. Админке витрина доверяет,
 * но не настолько, чтобы её сбой или подмена ответа стали чужим кодом у
 * покупателя. Не та ссылка — «не удалось открыть оплату».
 *
 * Исключение — `http:` на свою машину (`localhost`, `127.x.x.x`, `[::1]`):
 * браузер считает её безопасной наравне с https (Secure Contexts), чужой
 * сайт так не подставить, а локальный стенд с моком админки без неё не
 * проверить. Боевая админка такой ссылки не выдаёт.
 *
 * Возвращается та же строка, что пришла: разбор нужен для проверки, а
 * пересборка адреса могла бы поменять кодировку параметров эквайера.
 */
export function paymentUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol === 'https:') return raw
  if (url.protocol === 'http:' && isLoopback(url.hostname)) return raw
  return null
}

function isLoopback(host: string): boolean {
  return host === 'localhost' || host === '[::1]' || /^127(\.\d{1,3}){3}$/.test(host)
}

/** Что сказать у кнопки «Оплатить», когда ссылку не выдали. */
export type PayFailure =
  /**
   * По заказу открыта ссылка Продамуса: другим способом — только через
   * `minutes`; `seconds` — тот же срок точно: по нему кнопка снимает
   * закрепление, и «сменить можно через N мин» сбывается (ревью сдачи, С-1).
   */
  | { kind: 'busy'; minutes: number; seconds: number }
  /** Заказ уже оплачен, закрыт, изменился или оплата идёт прямо сейчас. */
  | { kind: 'conflict' }
  /**
   * Тот же 409, но способ закреплён — оплату этим способом уже начинали.
   * Тогда это почти наверняка оплата в пути (Т-Банк на 3-D Secure, ссылка
   * Продамуса), и сказать надо «оплата уже идёт», а не «обновите страницу».
   */
  | { kind: 'progress' }
  /**
   * 409 без срока по заказу с Продамусом: по его ссылке пришли деньги, но
   * заказу не засчитаны (сумма не та и т. п.), и оплату сверяет магазин
   * (docs/21 §4). Срока у такой блокировки нет — ни «через минуту», ни
   * «оплатить снова»: «оплата проверяется, не платите повторно» и контакты.
   */
  | { kind: 'review' }
  /** Этим способом не вышло, а рядом есть другой. */
  | { kind: 'method' }
  /**
   * Выбранный вариант оплаты (пачка 11: в долларах, в евро) сейчас недоступен
   * — выключен или курса нет. Не «не удалось открыть оплату», а «выберите
   * другой вариант»: рубли, скорее всего, открываются. `refusal` — причина из
   * ответа админки (заказ ниже минимума — с суммами), разбирает lib/pay-options.
   */
  | { kind: 'option'; refusal?: unknown }
  /** Слишком много запросов (429): повторить через `seconds`. */
  | { kind: 'rate'; seconds: number }
  | { kind: 'pay' }

/** Продамус: у его 409 без срока свой смысл (`review`). */
const PRODAMUS = 'prodamus'

/**
 * Ответ ручки витрины `POST /api/orders/:number/pay` → что сказать.
 * `busy` важнее всего: в этот момент нельзя подталкивать к другому способу —
 * оплата по прежней ссылке ещё может пройти, и вторая стала бы двойной.
 * `locked` — способ закреплён (`payLock`): 409 без срока тогда `progress`.
 * `previous` — кем заказ начинали оплачивать (`paymentProvider`): 409 без
 * срока по Продамусу — `review`, оплату сверяет магазин. Оказался заказ
 * всё-таки оплачен или закрыт — родитель перечитает его, и кнопка уйдёт.
 */
export function payFailure(
  status: number,
  payload: unknown,
  canChoose: boolean,
  locked = false,
  previous: string | null = null,
): PayFailure {
  const p = (typeof payload === 'object' && payload !== null ? payload : {}) as {
    error?: unknown
    retryAfter?: unknown
    refusal?: unknown
  }
  if (p.error === 'busy') {
    const sec = typeof p.retryAfter === 'number' ? clampRetry(p.retryAfter) : null
    return { kind: 'busy', minutes: sec ? waitMinutes(sec) : BUSY_DEFAULT_MIN, seconds: sec ?? BUSY_DEFAULT_MIN * 60 }
  }
  if (p.error === 'rate') return { kind: 'rate', seconds: rateWait(p) }
  if (status === 409 || p.error === 'conflict') {
    if (previous === PRODAMUS) return { kind: 'review' }
    return locked ? { kind: 'progress' } : { kind: 'conflict' }
  }
  if (p.error === 'option') return { kind: 'option', ...(p.refusal ? { refusal: p.refusal } : {}) }
  if (canChoose && p.error === 'invalid') return { kind: 'method' }
  return { kind: 'pay' }
}

/* ─── Опрос статуса ────────────────────────────────────────────────────── */

/**
 * Опрос заказа, пока банк не подтвердил оплату: сначала часто, с нарастающей
 * паузой (уведомление обычно приходит за секунды), потом раз в 30 с ещё около
 * 10 минут (банк задержался, покупатель на 3-D Secure), потом — `over`:
 * опроса нет, текст без «статус обновится сам», и кнопка «Проверить статус».
 * Раньше опрос кончался через минуту, а обещание оставалось на экране навсегда.
 */
export type PollStage = 'fast' | 'slow' | 'over'

/**
 * Частая стадия — паузы перед каждым следующим перечитыванием: 2, 3, 5, 8,
 * 13 с, 31 с всего (аудит D-10). Раньше было 12 раз по 3 с на «заказ принят»
 * и 12 по 5 с на странице заказа: 50 покупателей, вернувшихся из банка за
 * минуту, давали до 600 запросов общего ключа за 36 с. Теперь — пять, и
 * первые два — в те же секунды, когда уведомление обычно и приходит. Одна на
 * обе страницы.
 */
export const FAST_POLL_MS = [2_000, 3_000, 5_000, 8_000, 13_000] as const
export const FAST_POLLS = FAST_POLL_MS.length
export const SLOW_POLL_MS = 30_000
/**
 * 21 × 30 с — около 10 минут после частого опроса. На один больше прежних 20:
 * частая стадия стала короче (31 с вместо 36 и 60), а всё ожидание до
 * «Проверить статус» — не короче прежнего (661 с против 636 и 660).
 */
export const SLOW_POLLS = 21

/** Сколько ждать до опроса номер `polls` (считая с нуля) и какая это стадия. */
export function pollStep(polls: number): { stage: PollStage; delay: number | null } {
  if (polls < FAST_POLLS) return { stage: 'fast', delay: FAST_POLL_MS[polls] }
  if (polls < FAST_POLLS + SLOW_POLLS) return { stage: 'slow', delay: SLOW_POLL_MS }
  return { stage: 'over', delay: null }
}

/* ─── Закрепление способа ──────────────────────────────────────────────── */

/**
 * Платить только тем же способом, без выбора (аудит B-06).
 *
 * `paymentProvider` админка пишет в заказ в той же транзакции, что выдаёт
 * ссылку: есть способ — ссылку выдавали, и её ещё могут оплатить (Продамус
 * своего статуса не отдаёт, Т-Банк бывает на 3-D Secure). Другой способ в это
 * время — путь к двойной оплате, и админка его всё равно не выдаст (409 со
 * сроком). Так — откуда бы покупатель ни пришёл: «Вернуться в магазин»,
 * ссылка из письма, «заказ принят» после долгого ожидания банка.
 *
 * Банк отказал (статус `failed` или признак `failed` от Т-Банка) — ссылка
 * уже не оплатится, и способ можно сменить: ради этого выбор и есть.
 */
export function payLock(args: { paymentStatus: string; paymentProvider?: string | null; flag: PaymentFlag }): boolean {
  return Boolean(args.paymentProvider) && args.paymentStatus !== 'failed' && args.flag !== 'failed'
}

/* ─── «Заказ принят» ───────────────────────────────────────────────────── */

/**
 * Что писать на «заказ принят», перечитывать ли заказ и закреплять ли способ.
 *
 * Тревога «не удалось открыть оплату» — только по признаку `error` от ручки
 * заказа: заказ создан, ссылку админка не выдала (аудит B-04). `paymentProvider:
 * null` сам по себе — не сбой: способ пишется в заказ вместе с выдачей ссылки,
 * и `null` значит лишь «оплату ещё не начинали». Тогда спокойное «заказ ждёт
 * оплаты» и «Оплатить», без ожидания банка, в котором покупатель не был.
 * `undefined` — админка поля не отдаёт (старее выбора способа), и судить по
 * нему нельзя: ждём банк, как раньше.
 *
 * Ожидание банка идёт по расписанию `pollStep`: `pending` — частый опрос,
 * кнопки нет; `pendingLong` — редкий опрос, кнопка уже есть; `stale` — опрос
 * кончился, обещания «обновится сам» больше нет, есть «Проверить статус».
 *
 * `none` — онлайн-оплаты у заказа нет (пустой список у страны или заказ
 * «счётом»): «попробуйте ещё раз» вело бы в тупик, повторять нечем. Тогда
 * честно — «заказ сохранён, магазин свяжется с вами». Пришедшие деньги важнее.
 *
 * `cancelled` — заказ отменён: ни ожидания банка, ни «попробуйте ещё раз», ни
 * «Оплатить». Что именно сказать об отмене — по оплате и способу (`cancelKind`):
 * отмена важнее и пришедших денег — у отменённого оплаченного заказа это
 * «деньги вернём», а не «заказ оплачен».
 */
export function donePayView(args: {
  paymentStatus: string
  paymentProvider?: string | null
  flag: PaymentFlag
  stage: PollStage
  none?: boolean
  /** Статус заказа: `cancelled` и `refunded` — заказ закрыт, платить уже нечего. */
  status?: string
}): {
  text: 'paid' | 'failed' | 'notOpened' | 'unpaid' | 'pending' | 'pendingLong' | 'stale' | 'unavailable' | 'cancelled'
  poll: boolean
  lock: boolean
} {
  const { paymentStatus: status, stage } = args
  const lock = payLock(args)
  const waiting = (): { text: 'pending' | 'pendingLong' | 'stale'; poll: boolean; lock: boolean } =>
    stage === 'fast'
      ? { text: 'pending', poll: true, lock }
      : stage === 'slow'
        ? { text: 'pendingLong', poll: true, lock }
        : { text: 'stale', poll: false, lock }
  if (closedOrder(args.status)) return { text: 'cancelled', poll: false, lock: false }
  if (status === 'paid') return { text: 'paid', poll: false, lock: false }
  // Деньги уже у банка: подтверждение в пути, что бы ни случилось со ссылкой.
  if (status === 'authorized') return waiting()
  if (args.none) return { text: 'unavailable', poll: false, lock: false }
  if (status === 'failed') return { text: 'failed', poll: false, lock: false }
  if (args.flag === 'error') return { text: 'notOpened', poll: false, lock }
  if (args.paymentProvider === null) return { text: 'unpaid', poll: false, lock: false }
  return waiting()
}

/**
 * Показывать ли текст страницы над кнопкой «Оплатить», когда у кнопки может
 * быть своё сообщение (`buttonSays`: отказ в смене способа, «оплата уже идёт»,
 * «оплата проверяется»).
 *
 * Тревога на экране одна, и та, что новее. «Оплата не прошла» и «не удалось
 * открыть оплату» зовут попробовать ещё раз — а кнопка уже ответила на эту
 * попытку: под «попробуйте ещё раз» стояло «оплата проверяется — не платите
 * повторно» (2б1, П-2). Спокойные тексты и итог оплаты остаются.
 */
export function payTextShown(text: string, buttonSays: boolean): boolean {
  return !(buttonSays && (text === 'failed' || text === 'notOpened'))
}

/**
 * «Не получается оплатить? Напишите менеджеру» под кнопкой: раскрыто сразу,
 * когда оплата не прошла, не открылась или банк молчит (текст и зовёт написать
 * — контакты должны быть рядом, а не в подвале). Заказ спокойно ждёт оплаты —
 * свёрнуто, одной строкой. Сообщение у самой кнопки раскрывает его тоже.
 */
export function payHelpOpen(text: string): boolean {
  return text === 'failed' || text === 'notOpened' || text === 'stale'
}

/* ─── Страница заказа ──────────────────────────────────────────────────── */

/**
 * Статус заказа, оплаты или доставки на языке витрины — по коду (аудит B-08).
 *
 * Админка отдаёт подписи только по-русски, и на /en и /ar покупатель читал
 * «Новый», «Ожидает». Слова для кодов — в lib/content (`checkout.status.codes`),
 * по-русски — те же, что у админки. Подпись админки — запасная: код, которого
 * витрина ещё не знает (новый статус в админке появится раньше перевода),
 * лучше показать её словами, чем ничем; нет и её — сам код.
 *
 * `hasOwn`, а не поиск по ключу: код `constructor` достал бы из словаря не текст.
 */
export function statusText(names: Readonly<Record<string, string>>, code: string, label: string): string {
  return code && Object.hasOwn(names, code) ? names[code] : label || code
}

/**
 * Что писать над кнопкой «Оплатить» на странице заказа.
 *
 * `alert` — сказать вслух сразу: банк только что отказал. `lock` — платить
 * тем же способом, без выбора (`payLock`). `poll` — перечитывать заказ по
 * расписанию `pollStep`: оплату начинали, уведомление банка могло
 * задержаться, и «статус обновится сам» должно сбыться на экране. Опрос
 * кончился (`over`) — `stale`: текст без этого обещания и «Проверить статус».
 *
 * `none` — онлайн-оплаты у заказа нет (пустой список у страны или заказ
 * «счётом»): кнопки «Оплатить» не будет, и над её местом — «заказ сохранён,
 * магазин свяжется с вами» (docs/21 §4).
 *
 * `cancelled` — заказ отменён: без опроса и без «Оплатить»; что сказать —
 * `cancelKind`.
 */
export function orderPayNote(args: {
  paymentStatus: string
  paymentProvider?: string | null
  flag: PaymentFlag
  stage: PollStage
  none?: boolean
  /** Статус заказа: `cancelled` и `refunded` — заказ закрыт, платить уже нечего. */
  status?: string
}): {
  text: 'failed' | 'returned' | 'stale' | 'unpaid' | 'unavailable' | 'cancelled'
  alert: boolean
  lock: boolean
  poll: boolean
} {
  // Отмена — итог: признак отказа в адресе и стадия опроса после неё не важны.
  if (closedOrder(args.status)) return { text: 'cancelled', alert: false, lock: false, poll: false }
  if (args.none) return { text: 'unavailable', alert: false, lock: false, poll: false }
  if (args.flag === 'failed' || args.paymentStatus === 'failed') {
    return { text: 'failed', alert: args.flag === 'failed', lock: false, poll: false }
  }
  const lock = payLock(args)
  // Оплату начинали (способ у заказа есть) или покупатель только что ушёл со
  // страницы Продамуса — ждём банк по расписанию.
  if (args.paymentProvider || args.flag === 'return') {
    return args.stage === 'over'
      ? { text: 'stale', alert: false, lock, poll: false }
      : { text: 'returned', alert: false, lock, poll: true }
  }
  return { text: 'unpaid', alert: false, lock, poll: false }
}

/* ─── Заказ отменён ────────────────────────────────────────────────────── */

/**
 * Заказ закрыт: отменён (`cancelled`) или возвращён (`refunded`). Платить уже
 * нечего — ни опроса, ни «Оплатить» (как `isPayable` и `shopContacts`).
 * Возвращённый витрина показывает как отменённый с возвратом (`cancelKind`).
 */
function closedOrder(status: string | undefined): boolean {
  return status === 'cancelled' || status === 'refunded'
}

/**
 * Что сказать об отменённом заказе (`status: cancelled`) — на «заказ принят»
 * и на странице заказа. Не отменён и не возвращён — `null`. Заголовок «заказ
 * принят» — «Заказ отменён» у всех, кнопки «Оплатить» нет ни у одного
 * (оплатить закрытый заказ админка не даст, 409).
 *
 *   • `refund` — деньги пришли (`paid`), а заказ отменён: так приходит заказ,
 *     оплаченный через Продамус, — у него нет API возврата, и магазин
 *     возвращает деньги руками (docs/21 §4, пачка 7 админки, с 04.11.2026).
 *     «Оплата не поступила» тут — неправда: «деньги вернём» и контакты;
 *   • `refunded` — возврат отмечен в админке: «деньги возвращены»;
 *   • `unpaid` — онлайн-заказ (`card`/`sbp`) без денег: так админка закрывает
 *     неоплаченный заказ сама через два часа (docs/21 §2) — «оплата не
 *     поступила» и путь оформить заново;
 *   • `closed` — заказ без онлайн-оплаты («счётом», при получении): платить
 *     онлайн не предлагали, и «оплата не поступила» было бы неправдой —
 *     просто «заказ отменён».
 *
 * Деньги, которые банк только держит (`authorized`), — ещё не деньги
 * магазина: при отмене банк их отпустит, это `unpaid`.
 *
 * Заказ возвращён (`status: refunded`) — отдельного блока у витрины нет, он
 * показывается как отменённый с возвратом:
 *   • `returnRefund` — деньги ещё у магазина (`paid`): «заказ возвращён,
 *     деньги вернём» и контакты;
 *   • `returnRefunded` — любая другая оплата: «заказ возвращён, деньги
 *     возвращены».
 */
export type CancelKind = 'refund' | 'refunded' | 'unpaid' | 'closed' | 'returnRefund' | 'returnRefunded'

export function cancelKind(order: { status?: string; paymentStatus: string; paymentMethod?: string }): CancelKind | null {
  if (order.status === 'refunded') return order.paymentStatus === 'paid' ? 'returnRefund' : 'returnRefunded'
  if (order.status !== 'cancelled') return null
  if (order.paymentStatus === 'paid') return 'refund'
  if (order.paymentStatus === 'refunded') return 'refunded'
  return order.paymentMethod === 'card' || order.paymentMethod === 'sbp' ? 'unpaid' : 'closed'
}

/**
 * Ячейка «Оплата» на странице заказа — своя подпись вместо подписи админки,
 * когда та спорит с блоком отмены: у отменённого оплаченного заказа админка
 * пишет «Оплачен», а рядом стоит «деньги вернём». `refundDue` — «Ожидает
 * возврата» (`refund`, `returnRefund`), `refunded` — «Возвращено» (`refunded`,
 * `returnRefunded`). `null` — подпись админки как есть.
 */
export function paymentCell(order: { status?: string; paymentStatus: string; paymentMethod?: string }): 'refundDue' | 'refunded' | null {
  const kind = cancelKind(order)
  if (kind === 'refund' || kind === 'returnRefund') return 'refundDue'
  if (kind === 'refunded' || kind === 'returnRefunded') return 'refunded'
  return null
}

/**
 * «Оформить заново»: позиции отменённого заказа → строки корзины.
 *
 * Товар находится по артикулу варианта (у товара без вариантов артикул —
 * его собственный, lib/admik-catalog): в заказе админки slug-а нет. Подарок
 * по промокоду не возвращается — его даёт промокод, а не корзина; снятые с
 * продажи позиции — тоже, их нечем положить. Что уже лежит в корзине, не
 * удваиваем: добавляется только недостающее до количества в заказе.
 * `found` — сколько позиций заказа нашлось в каталоге: ноль — возвращать
 * нечего, и вместо «Оформить заново» — каталог.
 */
export function reorderLines(
  items: readonly { sku: string; qty: number; isGift?: boolean }[],
  products: readonly { id: string; variants: readonly { sku: string }[] }[],
  cart: readonly { id: string; variant: string; qty: number }[],
): { add: { id: string; variant: string; qty: number }[]; found: number } {
  const add: { id: string; variant: string; qty: number }[] = []
  let found = 0
  for (const item of items) {
    const qty = Math.min(99, Math.trunc(item.qty))
    if (item.isGift || !item.sku || !(qty >= 1)) continue
    const product = products.find((p) => p.variants.some((v) => v.sku === item.sku))
    if (!product) continue
    found += 1
    const inCart = cart.find((l) => l.id === product.id && l.variant === item.sku)?.qty ?? 0
    if (qty > inCart) add.push({ id: product.id, variant: item.sku, qty: qty - inCart })
  }
  return { add, found }
}

/* ─── Заказ без онлайн-оплаты ──────────────────────────────────────────── */

/**
 * Способ оплаты заказа, когда у страны покупателя онлайн-оплаты нет: «счёт»
 * (`invoice`) — магазин свяжется и договорится об оплате сам.
 *
 * Не `card`: неоплаченный заказ `card`/`sbp` с витрины админка отменяет сама
 * через два часа (docs/21 §2, автоотмена) — заказ, по которому магазин ещё
 * не успел связаться с покупателем, пропал бы вместе с резервом. `invoice`
 * админка онлайн не считает и не трогает; `cod` («при получении») был бы
 * неправдой — как платить, магазин ещё не сказал.
 */
export const SHOP_CONTACT_METHOD = 'invoice'

export function orderPaymentMethod<M extends string>(method: M, noOnline: boolean): M | typeof SHOP_CONTACT_METHOD {
  return noOnline && (method === 'card' || method === 'sbp') ? SHOP_CONTACT_METHOD : method
}

/**
 * Заказ «счётом», открытый и неоплаченный: на «заказ принят» и странице
 * заказа — «магазин свяжется с вами», без кнопки «Оплатить».
 */
export function shopContacts(order: { paymentMethod: string; status: string; paymentStatus: string }): boolean {
  if (order.paymentMethod !== SHOP_CONTACT_METHOD) return false
  if (order.status === 'cancelled' || order.status === 'refunded') return false
  return order.paymentStatus === 'pending' || order.paymentStatus === 'failed'
}

/* ─── Ключ идемпотентности ─────────────────────────────────────────────── */

type CryptoLike = {
  randomUUID?: () => string
  getRandomValues?: <T extends ArrayBufferView | null>(array: T) => T
}

/**
 * Сменить ли ключ заказа после неудачной отправки.
 *
 * Новый — только после окончательного отказа: ручка заказа ответила 400, 409
 * или 422 и назвала причину (`{ error: <код> }`). Заказа нет, покупатель
 * исправит форму, и исправленная должна уйти новым заказом, а не повтором
 * прежнего ответа. Прежний — после сбоя сети, таймаута, 5xx и ответа без
 * причины: заказ мог и создаться, и повтор с тем же ключом вернёт его же, а
 * не оформит второй.
 */
export function renewIdempotencyKey(status: number | null, payload: unknown): boolean {
  if (status !== 400 && status !== 409 && status !== 422) return false
  return typeof payload === 'object' && payload !== null && typeof (payload as { error?: unknown }).error === 'string'
}

/**
 * Отпечаток заказа — то, из чего админка его соберёт: позиции, контакты, куда
 * везти (с адресом и пунктом), промокод, комментарий и страна (по ней ручка
 * выбирает способ оплаты заказа). Способ онлайн-оплаты и язык в него не
 * входят: они уходят в выдачу ссылки, а её ручка заказа просит и на повтор.
 * Строки — без пробелов по краям, как их обрежет ручка: лишний пробел в имени
 * заказ не меняет. `delivery: null` — доставка ещё не выбрана.
 *
 * Нужен дважды. Отказ отправки снимается, когда отпечаток сменился —
 * покупатель поправил расчёт или контакты (аудит A-08 Г). И отпечаток первой
 * попыток под ключом сверяются с отправленным, когда ручка ответила повтором
 * (`repeatNote`, A-21 Б).
 */
export function orderFingerprint(order: {
  items: readonly CheckoutItem[]
  customer: { name: string; email: string; phone: string }
  delivery: (DeliveryChoice & { address?: string }) | null
  promoCode?: string
  comment?: string
  country: string
}): string {
  const d = order.delivery
  const t = (v: string | undefined) => v?.trim() || null
  return JSON.stringify([
    order.items.map((i) => [i.slug, i.sku, i.qty]),
    [t(order.customer.name), t(order.customer.email), t(order.customer.phone)],
    d ? [d.type, d.cityCode ?? null, t(d.city), t(d.pvzCode), t(d.address)] : null,
    t(order.promoCode),
    t(order.comment),
    t(order.country)?.toUpperCase() ?? null,
  ])
}

/**
 * Ручка ответила повтором (200) — с каким заказом (аудит A-21 Б, пачка 9а+).
 *
 * После сбоя связи ключ заказа прежний (`renewIdempotencyKey`): заказ мог
 * создаться, и повтор с новым ключом оформил бы второй. Но покупатель тем
 * временем мог поменять корзину или адрес, а админка на тот же ключ вернёт
 * заказ, созданный одной из прежних попыток, — с её данными. Ключ от этого не
 * меняем: при потерянном ответе это и есть второй заказ. Какая попытка его
 * создала, витрина не знает — знает только, с чем уходила каждая:
 *
 * - `changed` — ни одна прежняя попытка не уходила с тем, что отправлено
 *   сейчас: заказ точно с прежними данными, изменения не учтены;
 * - `check` — одни прежние попытки уходили с этим же, другие — с другим:
 *   заказ мог создать любая — «заказ уже создан, проверьте состав и адрес».
 *   Раньше сверялась только первая попытка, и «изменения не учтены» писалось
 *   и там, где заказ создала попытка уже с последними данными;
 * - `null` — повтора нет (201) или все попытки уходили с тем же.
 *
 * `earlier` — отпечатки прежних попыток под этим ключом (`orderFingerprint`),
 * `sent` — этой.
 */
/**
 * Считать ли попытку «попыткой под ключом» (`repeatNote`). Отказ лимитом —
 * 429 витрины по IP или ключа витрины в админке — заказа не создавал и до
 * его создания не доходил (М-7, пачка 9а+++): с ним в отпечатках вместо
 * честного `changed` выходил `check`.
 */
export function attemptCounts(status: number | null): boolean {
  return status !== 429
}

export function repeatNote(status: number, earlier: readonly string[], sent: string): 'changed' | 'check' | null {
  if (status !== 200 || earlier.length === 0) return null
  if (earlier.every((p) => p === sent)) return null
  return earlier.every((p) => p !== sent) ? 'changed' : 'check'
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
