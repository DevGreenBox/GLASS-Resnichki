/**
 * Языки, валюты и страны витрины.
 *
 * Клиент назвал три языка (английский, русский, арабский) и четыре валюты
 * (рубль, доллар, евро, тенге). Дирхам добавлен потому, что бриф отдельно
 * описывает витрину ОАЭ, а арабская версия — это именно она.
 */

import { foreignCharge } from './pay-options.ts'

export const LOCALES = ['ru', 'en', 'ar'] as const
export type Locale = (typeof LOCALES)[number]
export const DEFAULT_LOCALE: Locale = 'ru'

export function isLocale(v: string): v is Locale {
  return (LOCALES as readonly string[]).includes(v)
}

/** Направление письма. Арабская витрина зеркалится целиком. */
export const DIR: Record<Locale, 'ltr' | 'rtl'> = { ru: 'ltr', en: 'ltr', ar: 'rtl' }

export const LOCALE_NAME: Record<Locale, string> = {
  ru: 'Русский',
  en: 'English',
  ar: 'العربية',
}

export const CURRENCIES = ['RUB', 'BYN', 'USD', 'EUR', 'KZT', 'AED'] as const
export type Currency = (typeof CURRENCIES)[number]

/**
 * Курсы — ЗАПАСНЫЕ: витрина считает цены по курсам админки (`ShopRates`,
 * `GET /payments/options` → `rates`, сквозная проверка сдачи, С-1), а эти —
 * только когда курса валюты там нет (админка старее или курс неизвестен).
 * Тогда справочная сумма подписана «ориентировочно» (`rateKind` → `rough`),
 * а не «по курсу магазина».
 *
 * Белорусский рубль поставлен по курсу ЦБ на 21.10.2026 (27,74 ₽ за 1 BYN),
 * остальные пришли из первой вёрстки и с тех пор разошлись с жизнью на
 * десятую часть. Пересчёт здесь — витринный: покупателю в Беларуси он
 * показывает привычный ценник, но эквайринг спишет рублёвую сумму заказа.
 * Поэтому всякая сумма не в рублях показывается справочной, со знаком «≈»
 * (`shownPrice`), а рядом с итогом стоит сумма списания в рублях
 * (`chargeAmounts`). Какой курс брать — вопрос владельцу, до ответа курсы те же.
 */
export const RATES: Record<Currency, number> = {
  RUB: 1,
  BYN: 1 / 27.7,
  USD: 1 / 92,
  EUR: 1 / 100,
  KZT: 5.2,
  AED: 1 / 25,
}

/**
 * Курс валюты из админки (`GET /payments/options` → `rates`): сколько рублей
 * за единицу валюты, на какую дату и чей — ЦБ (`cbr`) или ручной магазина
 * (`manual`, вкладка «Курсы валют»). Тем же курсом админка считает сумму к
 * оплате в валюте — поэтому цена на карточке, в корзине и в шапке с ней
 * сходится.
 */
export type ShopRate = { value: number; date: string; source: 'cbr' | 'manual' }
export type ShopRates = Readonly<Partial<Record<Currency, ShopRate>>>
export const NO_RATES: ShopRates = Object.freeze({})

/** Ответ админки → курсы валют витрины; не по форме — валюты нет (запасной курс). */
export function parseShopRates(raw: unknown): ShopRates {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return NO_RATES
  const out: Partial<Record<Currency, ShopRate>> = {}
  for (const cur of CURRENCIES) {
    if (cur === 'RUB' || !Object.hasOwn(raw, cur)) continue
    const r = (raw as Record<string, unknown>)[cur] as { value?: unknown; date?: unknown; source?: unknown } | null
    const n = typeof r?.value === 'number' ? r.value : typeof r?.value === 'string' && r.value.trim() ? Number(r.value) : NaN
    if (!Number.isFinite(n) || n <= 0 || typeof r?.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) continue
    out[cur] = { value: n, date: r.date, source: r.source === 'manual' ? 'manual' : 'cbr' }
  }
  return out
}

/** Чей курс у валюты витрины: ЦБ, магазина или запасной (`rough`); рубли и незнакомая — `null`. */
export type RateKind = 'cbr' | 'manual' | 'rough'
export function rateKind(currency: string, rates: ShopRates = NO_RATES): RateKind | null {
  if (currency === SHOP_CURRENCY || !Object.hasOwn(RATES, currency)) return null
  return rates[currency as Currency]?.source ?? 'rough'
}

/** Подпись справочной суммы в словаре оформления — по чьему курсу она посчитана. */
export function approxKey(kind: RateKind | null): 'approx' | 'approxCbr' | 'approxRough' {
  return kind === 'cbr' ? 'approxCbr' : kind === 'manual' ? 'approx' : 'approxRough'
}

/**
 * Рубли → валюта витрины. По курсу админки — тем же правилом, что сумма к
 * оплате (рубли / курс, вверх до цента, `foreignCharge`); в тенге — вверх до
 * целого. Курса нет — по запасному `RATES`, как раньше.
 */
export function convertRub(rub: number, currency: Currency, rates: ShopRates = NO_RATES): number {
  if (currency === 'RUB') return rub
  const r = rates[currency]
  if (r) return currency === 'KZT' ? Math.ceil(rub / r.value - 1e-9) : foreignCharge(rub, r.value)
  return rub * RATES[currency]
}

/** Сколько единиц валюты за рубль — для пересчёта границ фильтра цены. */
export function rateMult(currency: Currency, rates: ShopRates = NO_RATES): number {
  if (currency === 'RUB') return 1
  const r = rates[currency]
  return r ? 1 / r.value : RATES[currency]
}

/**
 * Локаль форматирования — из выбранного языка, а не из валюты.
 * Экспортируется, чтобы дата заказа и суммы считались по одной и той же
 * локали: два списка языков разъехались бы на первой же правке.
 */
export const INTL_LOCALE: Record<Locale, string> = { ru: 'ru-RU', en: 'en-US', ar: 'ar-AE' }

/**
 * Цена хранится в рублях (базовая валюта прайса) и пересчитывается на клиенте.
 * Intl сам ставит символ, разделители и позицию знака под язык — в арабской
 * версии это важнее всего, там порядок другой.
 */
export function formatPrice(rub: number, currency: Currency, locale: Locale, rates: ShopRates = NO_RATES): string {
  // Валюта приходит из хранилища браузера, а там бывает что угодно: валюта,
  // снятая с витрины, или пустая строка. Курса к ней нет — цена была `NaN`, а
  // пустой код ронял отрисовку (`RangeError`, аудит E-13). Такая — в рублях.
  const cur: Currency = Object.hasOwn(RATES, currency) ? currency : 'RUB'
  const value = convertRub(rub, cur, rates)
  return new Intl.NumberFormat(INTL_LOCALE[locale], {
    style: 'currency',
    currency: cur,
    maximumFractionDigits: cur === 'RUB' || cur === 'KZT' ? 0 : 2,
  }).format(value)
}

/**
 * Сумма в валюте, которую назвал сервер.
 *
 * `formatPrice` выше пересчитывает рублёвый прайс в валюту витрины по курсам
 * `RATES`. Здесь пересчёта нет намеренно: расчёт корзины и заказ приходят из
 * админки уже в валюте магазина, и переводить их ещё раз значило бы считать
 * курс дважды. Нужно только оформить число по правилам языка витрины.
 */
export function formatAmount(value: number, currency: string, locale: Locale): string {
  return new Intl.NumberFormat(INTL_LOCALE[locale], {
    style: 'currency',
    currency,
    maximumFractionDigits: currency === 'RUB' || currency === 'KZT' ? 0 : 2,
  }).format(value)
}

/**
 * Валюта, в которой магазин принимает оплату: в ней прайс, расчёт корзины и
 * заказ админки. Продамус и Т-Банк списывают только рубли (аудит A-16, B-03).
 */
export const SHOP_CURRENCY = 'RUB'

/**
 * Цена прайса так, как её видит покупатель. В рублях — как есть: это и есть
 * сумма списания. В другой валюте — со знаком «≈»: это пересчёт по курсам
 * `RATES`, зашитым в витрину, а спишет банк рубли и пересчитает их по своему
 * курсу. Без знака цена в дирхамах читалась окончательной (аудит E-18).
 *
 * Между «≈» и числом — неразрывный пробел: знак не должен уезжать на другую
 * строку от суммы, к которой относится.
 */
export function shownPrice(rub: number, currency: Currency, locale: Locale, rates: ShopRates = NO_RATES): string {
  const value = formatPrice(rub, currency, locale, rates)
  // Валюта без курса (`formatPrice` показал её в рублях) — без «≈»: это рубли.
  return currency === SHOP_CURRENCY || !Object.hasOwn(RATES, currency) ? value :`≈ ${value}`
}

/**
 * Сумма к списанию и справочный пересчёт — для итога корзины, оформления,
 * страницы заказа и «заказ принят».
 *
 * `charge` — сумма в валюте, которую назвал сервер, без пересчёта: её и спишет
 * банк. От валюты, выбранной в шапке, она не зависит — у оплаченного заказа
 * сумма больше не «меняется» при её смене (аудит B-03). `approx` — та же сумма
 * в валюте витрины со знаком «≈» (`shownPrice`); `null` — когда пересчитывать
 * нечего (витрина в рублях) или нечем (магазин считает не в рублях, а курсы у
 * витрины — только от рубля).
 */
export function chargeAmounts(
  value: number,
  valueCurrency: string,
  shown: Currency,
  locale: Locale,
  rates: ShopRates = NO_RATES,
): { charge: string; approx: string | null } {
  return {
    charge: formatAmount(value, valueCurrency, locale),
    approx: valueCurrency === SHOP_CURRENCY && shown !== SHOP_CURRENCY ? shownPrice(value, shown, locale, rates) : null,
  }
}

/**
 * Число со словом в правильной форме.
 *
 * «21 позиция», «22 позиции», «25 позиций» — в русском три формы, в
 * английском две, в арабском шесть. Правило выбора знает Intl.PluralRules,
 * поэтому здесь нет ни одного `n % 10`; наше дело — дать сами слова.
 * `other` обязателен, остальные формы берутся из него, если не заданы.
 */
export type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string }

export function plural(n: number, locale: Locale, forms: PluralForms): string {
  const rule = new Intl.PluralRules(INTL_LOCALE[locale]).select(n)
  const word = forms[rule] ?? forms.other
  const value = new Intl.NumberFormat(INTL_LOCALE[locale]).format(n)
  return `${value}\u00a0${word}`
}

export type Country = {
  code: string
  /** Название страны на всех трёх языках витрины: код ISO покупателю ничего не говорит. */
  name: Record<Locale, string>
  currency: Currency
  /** Как посылка уходит в эту страну. См. комментарий к COUNTRIES. */
  shipping: 'cdek' | 'post'
  /**
   * Название после «в / to / إلى», где оно отличается от `name`: «доставка в
   * Испанию», «delivery to the United Arab Emirates». Нет языка — берётся `name`.
   */
  to?: Partial<Record<Locale, string>>
}

/**
 * Страны, куда бренд отправляет заказы.
 *
 * Порядок не алфавитный: сначала СНГ, где работает СДЭК, потом остальное.
 * Так список читается как ответ на вопрос «как ко мне поедет посылка», а не
 * как справочник.
 *
 * Способ доставки — не свойство страны, а граница зоны СДЭК: по России и СНГ
 * посылку везёт он (курьером или до пункта выдачи), за их пределы уходит
 * Почта России. Отсюда и поле `shipping`: корзина по нему решает, показывать
 * ли выбор между курьером и пунктом выдачи, или ставить почту без вариантов.
 *
 * Так задумано, но не так устроено сейчас: почтового способа у магазина нет,
 * а СДЭК тарифами «Посылка» возит только Россию и ЕАЭС. Корзина и оформление
 * решают не по `shipping`, а по `servedOnline` из lib/checkout-delivery: в
 * остальные страны заказ пока принимает менеджер.
 *
 * Последней — «Другая страна» (`OTHER_COUNTRY`, пачка 10г, Т3): Грузия,
 * Израиль, Германия, Саудовская Аравия и все, кого нет в списке. Раньше им
 * приходилось выбирать чужую страну — и читать про её доставку и валюту.
 * Заказ туда принимает менеджер (`servedOnline` — нет): он свяжется и
 * предложит способ оплаты и доставки; страну покупательница называет сама.
 * Считается в долларах — валюте прайса для зарубежья. Это не код ISO: в
 * заявку менеджеру (lib/manager-order) уходит страна, которую она назвала.
 *
 * Валюта берётся из четырёх, названных клиентом (рубль, доллар, евро, тенге),
 * плюс дирхам для витрины ОАЭ и белорусский рубль: Беларусь — вторая страна
 * продаж после России, и российский ценник там читался ошибкой витрины.
 * Остальных национальных валют СНГ в списке нет, поэтому Азербайджан,
 * Армения, Киргизия, Узбекистан и Таджикистан считают в долларах — общей
 * валюте прайса для зарубежья. Заменить на манат, драм и прочее можно в одной
 * строке каждой: добавить код в CURRENCIES и курс в RATES.
 */
/** Код пункта «Другая страна» — не ISO, страны с таким кодом нет. */
export const OTHER_COUNTRY = 'OTHER'

export const COUNTRIES: Country[] = [
  {
    code: 'RU',
    name: { ru: 'Россия', en: 'Russia', ar: 'روسيا' },
    currency: 'RUB',
    shipping: 'cdek',
    to: { ru: 'Россию' },
  },
  {
    code: 'BY',
    name: { ru: 'Беларусь', en: 'Belarus', ar: 'بيلاروس' },
    currency: 'BYN',
    shipping: 'cdek',
  },
  {
    code: 'KZ',
    name: { ru: 'Казахстан', en: 'Kazakhstan', ar: 'كازاخستان' },
    currency: 'KZT',
    shipping: 'cdek',
  },
  {
    code: 'AZ',
    name: { ru: 'Азербайджан', en: 'Azerbaijan', ar: 'أذربيجان' },
    currency: 'USD',
    shipping: 'cdek',
  },
  {
    code: 'AM',
    name: { ru: 'Армения', en: 'Armenia', ar: 'أرمينيا' },
    currency: 'USD',
    shipping: 'cdek',
    to: { ru: 'Армению' },
  },
  {
    code: 'KG',
    name: { ru: 'Кыргызстан', en: 'Kyrgyzstan', ar: 'قيرغيزستان' },
    currency: 'USD',
    shipping: 'cdek',
  },
  {
    code: 'UZ',
    name: { ru: 'Узбекистан', en: 'Uzbekistan', ar: 'أوزبكستان' },
    currency: 'USD',
    shipping: 'cdek',
  },
  {
    code: 'TJ',
    name: { ru: 'Таджикистан', en: 'Tajikistan', ar: 'طاجيكستان' },
    currency: 'USD',
    shipping: 'cdek',
  },
  {
    code: 'TR',
    name: { ru: 'Турция', en: 'Türkiye', ar: 'تركيا' },
    currency: 'USD',
    shipping: 'post',
    to: { ru: 'Турцию' },
  },
  {
    code: 'ES',
    name: { ru: 'Испания', en: 'Spain', ar: 'إسبانيا' },
    currency: 'EUR',
    shipping: 'post',
    to: { ru: 'Испанию' },
  },
  {
    code: 'AE',
    name: { ru: 'ОАЭ', en: 'United Arab Emirates', ar: 'الإمارات' },
    currency: 'AED',
    shipping: 'post',
    to: { en: 'the United Arab Emirates' },
  },
  {
    code: OTHER_COUNTRY,
    name: { ru: 'Другая страна', en: 'Other country', ar: 'بلد آخر' },
    currency: 'USD',
    shipping: 'post',
    to: { ru: 'другую страну', en: 'another country' },
  },
]

/** Название страны после предлога направления: «в Испанию», «to Spain», «إلى إسبانيا». */
export function countryTo(c: Country, locale: Locale): string {
  return c.to?.[locale] ?? c.name[locale]
}

/** Подпись страны в выпадающем списке: «Россия · RUB», а не «RU · RUB». */
export function countryLabel(c: Country, locale: Locale): string {
  return `${c.name[locale]} · ${c.currency}`
}

/**
 * Длина варианта хранится строкой по-русски («микс 8–13 мм», «лента») — так
 * её набирают в админке, и переводов этого поля админка не держит. Здесь она
 * приводится к языку витрины: цифры и тире одинаковы во всех трёх, переводятся
 * только известные слова и единицы. Незнакомое слово остаётся как есть —
 * угаданный перевод хуже русского слова.
 *
 * Слово ищется целиком (не внутри «миксы» или «ленточные») и без учёта
 * регистра: в админке пишут и «Микс», и «8–14мм» слитно. Заглавная буква
 * переносится на перевод. «—» (в админке не указано) одинаково во всех трёх.
 */
const LENGTH_WORDS: Record<Exclude<Locale, 'ru'>, Record<string, string>> = {
  en: { мм: 'mm', мл: 'ml', микс: 'mix', лента: 'strip' },
  ar: { мм: 'مم', мл: 'مل', микс: 'ميكس', лента: 'شريط' },
}

/** Русское слово целиком: соседний знак — не буква (цифра, пробел, тире, край строки). */
const LENGTH_WORD = /(?<!\p{L})\p{L}+(?!\p{L})/gu

export function formatLength(value: string, locale: Locale): string {
  if (locale === 'ru') return value
  const words = LENGTH_WORDS[locale]
  return value.replace(LENGTH_WORD, (word) => {
    const lower = word.toLowerCase()
    const tr = Object.hasOwn(words, lower) ? words[lower] : null
    if (!tr) return word
    return word[0] === lower[0] ? tr : tr[0].toUpperCase() + tr.slice(1)
  })
}

/**
 * Изгиб словами страницы: «изгиб C», «C curl», «انحناء C». Значения — как в
 * админке, через запятую: один образ может объединять несколько изгибов.
 */
export function formatCurl(curls: string | readonly string[], locale: Locale): string {
  const value = typeof curls === 'string' ? curls : curls.join(', ')
  if (locale === 'en') return `${value} curl`
  return locale === 'ar' ? `انحناء ${value}` : `изгиб ${value}`
}

/**
 * Как изгиб называют в строке поиска. Подпись фильтра и подпись образа звучат
 * по-разному («Curl» и «C curl», «التجعيد» и «انحناء»), а по-русски букву часто
 * набирают кириллицей: «изгиб с» на русской раскладке — тот же изгиб C.
 */
const CURL_LOOKALIKE: Readonly<Record<string, string>> = { C: 'С', D: 'Д', L: 'Л', M: 'М' }

export function curlSearchForms(curl: string, locale: Locale): string[] {
  if (locale === 'en') return [formatCurl(curl, 'en'), `curl ${curl}`]
  if (locale === 'ar') return [formatCurl(curl, 'ar'), `التجعيد ${curl}`, `الانحناء ${curl}`]
  const cyrillic = curl.replace(/[A-Z]/g, (c) => CURL_LOOKALIKE[c] ?? c)
  return [formatCurl(curl, 'ru'), formatCurl(cyrillic, 'ru')]
}

/**
 * Определение языка и страны по заголовку Accept-Language.
 *
 * Геолокации по IP здесь нет намеренно: она требует внешнего сервиса, врёт при
 * VPN и роуминге, и её нельзя проверить на этапе вёрстки. Заголовок браузера
 * покупатель настраивает сам — это честнее. Выбор в любом случае
 * переспрашивается и сохраняется.
 */
export function pickLocale(acceptLanguage: string | null): Locale {
  if (!acceptLanguage) return DEFAULT_LOCALE
  const ranked = acceptLanguage
    .split(',')
    .map((part) => {
      const [tag, q] = part.trim().split(';q=')
      return { tag: tag.toLowerCase(), q: q ? Number(q) : 1 }
    })
    .sort((a, b) => b.q - a.q)

  for (const { tag } of ranked) {
    const base = tag.split('-')[0]
    if (base === 'ru' || base === 'en' || base === 'ar') return base
    // Языки СНГ ведут на русскую витрину: она им ближе английской.
    if (['be', 'uk', 'kk', 'ky', 'uz', 'tg', 'hy', 'az'].includes(base)) return 'ru'
  }
  // Язык есть, но не наш: немцу или французу английская витрина ближе русской.
  return 'en'
}

/* ─── Выбранный язык ───────────────────────────────────────────────────── */

/**
 * Cookie выбранного языка. Язык, выбранный переключателем, сильнее языка
 * браузера: покупательница с русским браузером выбрала English — при
 * следующем заходе на корень сайта или по ссылке из письма (`/orders/…`) её
 * встречает английская витрина, а не снова русская (аудит E-12). Валюта и
 * страна живут в localStorage, но корень и ссылку из письма переводит на язык
 * сервер, а ему видна только cookie.
 */
export const LANG_COOKIE = 'glass_lang'

/** Строка для `document.cookie`: год, весь сайт, без доступа с чужих сайтов. */
export function langCookie(lang: Locale, secure: boolean): string {
  return `${LANG_COOKIE}=${lang}; Max-Age=31536000; Path=/; SameSite=Lax${secure ? '; Secure' : ''}`
}

/** Язык для корня сайта и ссылки из письма: выбранный — он, иначе по заголовку браузера. */
export function preferredLocale(chosen: string | undefined, acceptLanguage: string | null): Locale {
  return chosen && isLocale(chosen) ? chosen : pickLocale(acceptLanguage)
}

/**
 * Адрес под языком посетителя для ссылки без языка: `/catalog?category=lashes`
 * → `/ru/catalog?category=lashes`, `/orders/<номер>?token=…` → `/ru/orders/…`.
 * Витрина живёт под `/<язык>/`, а такие ссылки приходят из писем админки,
 * закладок и чужих сайтов.
 *
 * Параметры переносятся целиком: без них переход потерял бы фильтры каталога
 * и ключ заказа из письма — и страница заказа сказала бы «заказ не найден»
 * тому, кто пришёл по правильной ссылке. Повторённый параметр — первым
 * значением, как его читают страницы. `path` — уже закодированный путь.
 */
export function langPath(
  lang: Locale,
  path: string,
  query: Record<string, string | string[] | undefined>,
): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === 'string') search.set(key, value)
    else if (Array.isArray(value) && value[0]) search.set(key, value[0])
  }
  return `/${lang}${path}${search.size ? `?${search}` : ''}`
}

/**
 * Ссылка из записи блога — на языке страницы.
 *
 * Из админки приходят и `/ru/product/…`, и `/product/…`, и абсолютный адрес
 * витрины `https://glassowm.com/ru/product/…`. Раньше язык дописывался только
 * пути без языка, и с английской и арабской ленты кадр вёл на русскую
 * карточку. Теперь язык в своей ссылке всегда язык страницы; свой адрес
 * узнаётся по хосту из `ownHosts` (с `www.` и без), чужой отдаётся как есть.
 */
export function pageHref(href: string, lang: Locale, ownHosts: readonly string[]): string {
  let path = href
  if (/^https?:\/\//i.test(href)) {
    let url: URL
    try {
      url = new URL(href)
    } catch {
      return href
    }
    const bare = (host: string) => host.toLowerCase().replace(/^www\./, '')
    if (!ownHosts.some((h) => bare(h) === bare(url.host))) return href
    path = `${url.pathname}${url.search}${url.hash}`
  }
  if (!path.startsWith('/') || path.startsWith('//')) return href

  const first = path.slice(1).split(/[/?#]/)[0]
  const rest = isLocale(first) ? path.slice(1 + first.length) : path
  return rest === '/' ? `/${lang}` : `/${lang}${rest}`
}

/**
 * Язык, на котором показывать текст без перевода: язык страницы, если на нём
 * текст есть; иначе русский — базовый язык админки (так же, как она сама
 * отдаёт карточку товара без перевода); иначе первый язык, где текст есть.
 * Текста нет нигде — язык страницы.
 */
export function fallbackLocale(lang: Locale, has: (l: Locale) => boolean): Locale {
  if (has(lang)) return lang
  return [DEFAULT_LOCALE, ...LOCALES].find(has) ?? lang
}

/**
 * Параметры адреса, которые на другой язык не переносятся. `token` — ключ
 * доступа к заказу из ссылки письма: страница заказа убирает его из адреса,
 * и новый адрес не должен вернуть его в историю браузера и журналы.
 */
const LANG_DROP = ['token']

/**
 * Адрес той же страницы на другом языке: путь, фильтры каталога, поиск
 * (`?q=`), `?payment=failed` страницы заказа и якорь — те же; меняется только
 * языковой префикс. Раньше переключатель отдавал один путь, и фильтры с
 * поиском терялись (аудит E-12).
 */
export function langHref(next: Locale, pathname: string, search: string, hash: string): string {
  const rest = pathname.split('/').slice(2).filter(Boolean).join('/')
  const params = new URLSearchParams(search)
  for (const key of LANG_DROP) params.delete(key)
  const query = params.toString()
  return `/${next}${rest ? `/${rest}` : ''}${query ? `?${query}` : ''}${hash && hash !== '#' ? hash : ''}`
}

/**
 * Страна из региона в заголовке: ru-RU → RU. Неизвестная — по языку витрины.
 *
 * `lang` — язык страницы, которую посетительница уже открыла. Он сильнее
 * языка системы: на русской витрине предлагать Испанию и евро нельзя, а
 * именно это и выходило у всех, у кого телефон настроен на английский.
 * `en-US` даёт регион US, которого в списке стран нет, и подстановка
 * скатывалась к фолбэку по языку браузера — то есть к `ES`.
 *
 * Поэтому регион из заголовка принимается, только если он не спорит с
 * витриной: страна СНГ на русской странице — это уточнение догадки
 * («Казахстан, а не Россия»), а Испания на русской — это уже не уточнение,
 * а подмена. Без `lang` поведение прежнее.
 */
export function pickCountry(acceptLanguage: string | null, lang?: Locale): string {
  // «Другая страна» — не регион: её покупательница выбирает сама.
  const known = new Set(COUNTRIES.map((c) => c.code).filter((code) => code !== OTHER_COUNTRY))
  // Английская витрина — это Европа: США в списке стран нет, и подставлять
  // страну, куда мы не возим, значит соврать про доставку на первом же экране.
  const byLocale: Record<Locale, string> = { ru: 'RU', en: 'ES', ar: 'AE' }
  const fallback = byLocale[lang ?? pickLocale(acceptLanguage)]

  if (acceptLanguage) {
    for (const part of acceptLanguage.split(',')) {
      const tag = part.trim().split(';')[0]
      const region = tag.split('-')[1]
      if (!region || !known.has(region.toUpperCase())) continue
      // Регион принимается, если язык этого же тега ведёт на ту витрину,
      // которая сейчас открыта: `ru-KZ` на русской — уточнение догадки,
      // `es-ES` на русской — подмена.
      if (lang && pickLocale(tag) !== lang) continue
      return region.toUpperCase()
    }
  }
  return fallback
}
