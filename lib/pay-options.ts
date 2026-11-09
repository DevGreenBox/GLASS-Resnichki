/**
 * Варианты оплаты покупательницы (решения владельца 06.11 и 09.11.2026, договор
 * Storefront API — 11-vybor-oplaty.md).
 *
 * Чем платить, решает покупательница, а не страна доставки: у неё может быть
 * карта российского банка, а живёт она где угодно, и наоборот. Варианты
 * присылает админка (`GET /payments/options?country=`): «карта российского
 * банка» и «СБП» — в рублях (эквайера решает настройка админки) и, если включены
 * и курс известен, «Visa или Mastercard иностранного банка» в валюте (Продамус).
 * Сумма в валюте — из расчёта корзины (`totals.foreign` в `/cart/quote`), с
 * подписью курса «по курсу ЦБ на ДД.ММ» или «по курсу магазина».
 *
 * Вариант один или ручки нет (админка старее пачки 11) — витрина выглядит как
 * раньше: выбор способа по провайдеру или его название (`choiceShown`).
 *
 * Правила без сети и без React — их исполняет `node --test`. Импортов нет.
 */

/** Вариант «в рублях»: в него же сводится всё, что не валюта. */
export const RUB_OPTION = 'card_rub'

export type RateSource = 'cbr' | 'manual'

/** Курс рубля: `value` рублей за единицу валюты; `date` — `YYYY-MM-DD`; `source` — ЦБ или курс магазина. */
export type Rate = { value: number; date: string; source: RateSource }

/**
 * Вариант оплаты из админки — в порядке показа. Иностранный — только с курсом.
 * `minAmount` — ниже него платёжная страница не примет оплату; `test` — тестовый
 * терминал: настоящие деньги не спишутся.
 */
export type PayOption = {
  id: string
  currency: string
  provider: string
  rate?: Rate
  minAmount?: number
  test?: boolean
}

/** Варианты по странам оформления на сайте и без страны — как списки способов (`CountryProviders`). */
export type CountryOptions = { byCountry: Record<string, PayOption[]>; rest: PayOption[] }

export const NO_COUNTRY_OPTIONS: CountryOptions = { byCountry: {}, rest: [] }

/** Сумма заказа в валюте варианта (`/cart/quote`, `totals.foreign`): её спишет банк. */
export type ForeignTotal = { amount: number; rate: Rate }
export type ForeignTotals = Record<string, ForeignTotal>

/** Оплата заказа в валюте (`GET /orders/:number`): сумма в валюте оплаты и курс, если пришёл. */
export type OrderPayment = { currency: string; amount: number; rate?: Rate }

/** Код варианта по форме договора: `card_rub`, `sbp_rub`, `card_usd`, `card_eur`. Остальное — мусор. */
export function isOptionId(v: unknown): v is string {
  return typeof v === 'string' && /^(card|sbp)_[a-z]{3}$/.test(v)
}

/** Знаков после запятой у курса — как у админки (`lib/payments/rates/convert.ts`). */
const RATE_DIGITS = 6
const RATE_SCALE = 10 ** RATE_DIGITS

const CURRENCY = /^[A-Z]{3}$/
const DAY = /^\d{4}-\d{2}-\d{2}$/

/** Число из ответа админки: NUMERIC приходит строкой («92.1234»). Не число или не больше нуля — `null`. */
function positive(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) && n > 0 ? n : null
}

/** Курс из ответа админки; не по форме — `null`, и иностранный вариант не показывается. */
export function parseRate(raw: unknown): Rate | null {
  const r = (raw ?? {}) as { value?: unknown; date?: unknown; source?: unknown }
  const value = positive(r.value)
  if (value === null || typeof r.date !== 'string' || !DAY.test(r.date)) return null
  return { value, date: r.date, source: r.source === 'manual' ? 'manual' : 'cbr' }
}

/**
 * Ответ `GET /payments/options` → варианты в порядке админки; не ответ по
 * договору (нет списка `options`) — `null`: тогда витрина живёт, как раньше,
 * по списку способов. Вариант не по форме, с неизвестным провайдером или
 * повтором — пропускается. Иностранный (не рубли) без курса — пропускается:
 * «показываются, только если курс известен».
 */
export function parseOptions(raw: unknown, isProvider: (v: unknown) => boolean): PayOption[] | null {
  const list = (raw as { options?: unknown } | null | undefined)?.options
  if (!Array.isArray(list)) return null
  const out: PayOption[] = []
  for (const item of list) {
    const o = (item ?? {}) as {
      id?: unknown
      currency?: unknown
      provider?: unknown
      rate?: unknown
      minAmount?: unknown
      test?: unknown
    }
    if (!isOptionId(o.id) || out.some((x) => x.id === o.id)) continue
    if (typeof o.currency !== 'string' || !CURRENCY.test(o.currency) || !isProvider(o.provider)) continue
    const min = positive(o.minAmount)
    const extra = { ...(min !== null ? { minAmount: min } : {}), ...(o.test === true ? { test: true } : {}) }
    if (o.currency === 'RUB') {
      out.push({ id: o.id, currency: 'RUB', provider: o.provider as string, ...extra })
      continue
    }
    const rate = parseRate(o.rate)
    if (rate) out.push({ id: o.id, currency: o.currency, provider: o.provider as string, rate, ...extra })
  }
  return out
}

/**
 * Суммы в валюте из расчёта (`totals.foreign`: `{ USD: { amount, rate, date,
 * source } }`). Сумма — строка с центами («25.37»). Не по форме — валюты нет.
 */
export function parseForeign(raw: unknown): ForeignTotals | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const out: ForeignTotals = {}
  for (const [currency, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!CURRENCY.test(currency) || currency === 'RUB') continue
    const v = (value ?? {}) as { amount?: unknown; rate?: unknown; date?: unknown; source?: unknown }
    const amount = positive(v.amount)
    const rate = parseRate({ value: v.rate, date: v.date, source: v.source })
    if (amount !== null && rate) out[currency] = { amount, rate }
  }
  return Object.keys(out).length ? out : undefined
}

/** Оплата в валюте у заказа; рубли или не по форме — `null` (страница пишет, как раньше). */
export function parseOrderPayment(raw: unknown): OrderPayment | null {
  const p = (raw ?? {}) as { currency?: unknown; amount?: unknown; rate?: unknown }
  if (typeof p.currency !== 'string' || !CURRENCY.test(p.currency) || p.currency === 'RUB') return null
  const amount = positive(p.amount)
  if (amount === null) return null
  const rate = parseRate(p.rate)
  return { currency: p.currency, amount, ...(rate ? { rate } : {}) }
}

/**
 * Варианты для страны покупательницы — как `providersFor`: есть список страны
 * — он и страна; нет — список «остальных стран», без страны.
 */
export function optionsFor(all: CountryOptions, country: string | null | undefined): PayOption[] {
  const code = typeof country === 'string' ? country.trim().toUpperCase() : ''
  return code && Object.prototype.hasOwnProperty.call(all.byCountry, code) ? all.byCountry[code] : all.rest
}

/**
 * Показывать ли блок «Как будете платить». Только когда есть из чего выбрать:
 * один вариант — это то, что витрина показывала и раньше, и она выглядит, как
 * раньше (способ по провайдеру или его название).
 */
export function choiceShown(options: readonly PayOption[]): boolean {
  return options.length >= 2
}

/** Есть ли вариант в валюте: тогда сумма в валюте витрины — справочная, а не «банк спишет рубли». */
export function foreignShown(options: readonly PayOption[]): boolean {
  return options.some((o) => o.currency !== 'RUB')
}

/**
 * Какой вариант отмечен: выбранный, пока он есть и доступен, иначе первый
 * доступный (порядок админки). `off` — вариант сейчас нельзя выбрать (заказ ниже
 * минимума): покупательница видит это до нажатия, а не на странице банка.
 */
export function pickOption(
  options: readonly PayOption[],
  picked: string | null | undefined,
  off: (option: PayOption) => boolean = () => false,
): string {
  if (picked && options.some((o) => o.id === picked && !off(o))) return picked
  return options.find((o) => !off(o))?.id ?? ''
}

/** Сумма в валюте варианта ниже его минимума? Сравнение в центах, минимума нет — нет. */
export function optionBelowMin(option: PayOption, amount: number): boolean {
  return option.minAmount !== undefined && Math.round(amount * 100) < Math.round(option.minAmount * 100)
}

/** Сумма в рублях (и суммы из расчёта) делает вариант недоступным? Суммы нет — решит расчёт. */
export function optionOff(option: PayOption, rubTotal: number | null | undefined, foreign?: ForeignTotals): boolean {
  if (rubTotal === null || rubTotal === undefined) return false
  const charge = optionCharge(option, rubTotal, foreign)
  return charge !== null && optionBelowMin(option, charge.amount)
}

/**
 * Почему админка отказала в варианте (`refusal` у `422 option_unavailable`):
 * заказ ниже минимума — с суммами, чтобы сказать словами. Остальное — общий текст.
 */
export type OptionRefusal = { reason: 'below_min'; currency: string; min: number; amount: number } | { reason: 'other' }

export function parseRefusal(raw: unknown): OptionRefusal {
  const r = (raw ?? {}) as { reason?: unknown; currency?: unknown; minAmount?: unknown; min?: unknown; amount?: unknown }
  const min = positive(r.minAmount ?? r.min)
  const amount = positive(r.amount)
  return r.reason === 'below_min' && typeof r.currency === 'string' && CURRENCY.test(r.currency) && min !== null && amount !== null
    ? { reason: 'below_min', currency: r.currency, min, amount }
    : { reason: 'other' }
}

/** Вариант по валюте оплаты заказа — чтобы «Оплатить заново» начинал с того же. */
export function optionOfCurrency(options: readonly PayOption[], currency: string | null | undefined): string | null {
  const c = currency || 'RUB'
  return options.find((o) => o.currency === c)?.id ?? null
}

/**
 * Рубли → валюта по правилу админки (`rubKopToForeignMinor`): рубли / курс,
 * округление ВВЕРХ до цента. Считается в копейках и миллионных долях курса,
 * целыми (BigInt), чтобы 0,1 + 0,2 не дали лишний цент. Знаков курса — столько
 * же, сколько у админки, шесть: при округлении до четырёх справочная цена с
 * ручным курсом расходилась с суммой к оплате на цент (ревью второго круга,
 * мелочь 10).
 */
export function foreignCharge(rub: number, rate: number): number {
  const kopecks = Math.round(rub * 100)
  const micro = Math.round(rate * RATE_SCALE)
  // `BigInt` бросает на нечисле, а исключение здесь — упавшая отрисовка цены.
  if (!Number.isFinite(kopecks) || !Number.isFinite(micro) || kopecks <= 0 || micro <= 0) return 0
  const m = BigInt(micro)
  return Number((BigInt(kopecks) * BigInt(RATE_SCALE) + m - BigInt(1)) / m) / 100
}

/** Курс «рублей за единицу валюты» — со всеми его знаками, как он задан в админке. */
export function formatRate(rate: number, intlLocale: string): string {
  return new Intl.NumberFormat(intlLocale, {
    style: 'currency',
    currency: 'RUB',
    minimumFractionDigits: 2,
    maximumFractionDigits: RATE_DIGITS,
  }).format(rate)
}

/**
 * Сколько спишет банк этим вариантом: рубли — итог расчёта; валюта — сумма из
 * расчёта (`foreign`), а её нет (расчёт старее, кнопка «Оплатить заново» без
 * расчёта) — пересчёт по курсу варианта тем же правилом, что у админки.
 * Курса нет вовсе — `null`.
 */
export function optionCharge(
  option: PayOption,
  rubTotal: number,
  foreign?: ForeignTotals,
): { amount: number; currency: string; rate?: Rate } | null {
  if (option.currency === 'RUB') return { amount: rubTotal, currency: 'RUB' }
  const from = foreign?.[option.currency]
  if (from) return { amount: from.amount, currency: option.currency, rate: from.rate }
  if (!option.rate) return null
  return { amount: foreignCharge(rubTotal, option.rate.value), currency: option.currency, rate: option.rate }
}

/** «2026-11-06» → «06.11» — для «по курсу ЦБ на 06.11». */
export function rateDay(date: string): string {
  const m = DAY.exec(date) ? date.split('-') : null
  return m ? `${m[2]}.${m[1]}` : date
}

/**
 * С какого варианта начинает «Оплатить заново»: оплату начинали — с варианта
 * её валюты (`current`, из заказа админки: он важнее), иначе — с выбранного на
 * оформлении в этом браузере (`saved`), иначе первый. Вариант, которого больше
 * нет в списке, не отмечается — отмечен первый (`pickOption`).
 */
export function startOption(
  options: readonly PayOption[],
  current: string | null | undefined,
  saved: string | null | undefined,
): string {
  const known = (id: string | null | undefined) => Boolean(id) && options.some((o) => o.id === id)
  // Карта и СБП оба в рублях: по валюте заказа их не различить, а выбранный на оформлении точнее.
  const sameCurrency = options.find((o) => o.id === current)?.currency === options.find((o) => o.id === saved)?.currency
  return pickOption(options, known(current) && !(known(saved) && sameCurrency) ? current : saved)
}

/**
 * Вариант из тела запроса браузера → вариант для выдачи ссылки (`initPayment`).
 * Не по форме (`card_xxx`) — `undefined`, и ссылка просится, как раньше. По
 * форме — уходит в админку всегда: выбрала покупательница доллары — молча
 * выдать ей рубли нельзя, даже если варианты страны сейчас не прочитаны;
 * выключенный вариант админка отвергнет сама (`422 option_unavailable`).
 * Провайдер — из вариантов страны (`options`), если вариант среди них: им
 * проверяется выданная ссылка.
 */
export function parseOption(raw: unknown, options: readonly PayOption[]): { id: string; provider?: string } | undefined {
  if (!isOptionId(raw)) return undefined
  const found = options.find((o) => o.id === raw)
  return found ? { id: found.id, provider: found.provider } : { id: raw }
}

/**
 * Админка отказала в варианте: выключен или курса нет (договор —
 * `422 option_unavailable`). Код — в `code` или `reason` ошибки: какое поле
 * выберет админка, договор не уточняет, а смысл один.
 */
export function optionUnavailable(res: { status: number; detail?: { code?: string; reason?: string } }): boolean {
  return res.status === 422 && (res.detail?.code === 'option_unavailable' || res.detail?.reason === 'option_unavailable')
}

/**
 * Закреплён ли вариант у «Оплатить заново» (ревью сдачи, С-1): только пока
 * действует отказ админки `busy` — по заказу жива ссылка в другой валюте, и
 * сменить вариант нельзя до её срока (`held` родитель снимает по `retryAfter`).
 * Начатая оплата сама по себе (`lock`, «оплату начинали и банк не отказал»)
 * вариант не закрепляет: Продамус отказ банка в статус заказа не пишет, и
 * закрепление держалось бы до автоотмены — покупательница с неподошедшей
 * картой не могла сменить рубли на доллары и обратно. Тем же вариантом админка
 * отдаст ту же живую ссылку; другим — новую, если прежняя истекла, или `busy`.
 */
export function optionLocked(choice: boolean, held: boolean, previous: string | null): boolean {
  return choice && held && previous !== null
}

/**
 * Строка об оплате в валюте у заказа: деньги пришли (`paid`, и после возврата
 * — платили же) — «Оплачено: $25.37 (2 300 ₽ по курсу …)»; ждём банк
 * (`pending`) — «К оплате: …»; отказ банка и прочее — строки нет: следующая
 * попытка пойдёт по новому курсу, и прежняя сумма только запутала бы.
 * «К оплате» — только у открытого заказа (`open`, lib/order-facts
 * `orderSituation`; ревью сдачи, С-2): у отменённого это неправда, а у оплаты
 * на проверке и у денег после отмены — подсказка заплатить второй раз, ровно
 * против блока над строкой. «Оплачено» — при любой ситуации.
 */
export function paymentLineKind(paymentStatus: string, open = true): 'paid' | 'due' | null {
  if (paymentStatus === 'paid' || paymentStatus === 'refunded') return 'paid'
  return paymentStatus === 'pending' && open ? 'due' : null
}
