/**
 * Доставка на оформлении: в какие страны заказ оформляется на сайте, когда
 * доставку отдавать в расчёт и что писать в строке «Доставка», под полем
 * «Город» и в блоке пунктов выдачи. Чистые функции без React — правило
 * проверяется тестом (`checkout-delivery.test.ts`), а не глазами.
 *
 * Правило одно: доставку считает админка по коду города СДЭК, а код приходит
 * только из подсказки. Название, вписанное руками, — ещё не город: по обрывку
 * «Мос» СДЭК вернёт цену чужого города или отказ, а «Октябрьских» у него
 * десятки, и без кода он выберет сам. Поэтому, пока город не выбран из списка,
 * доставка в расчёт не уходит вовсе — ни на букву, ни на паузу, — а в строке
 * «Доставка» нет ни цены, ни ошибки.
 *
 * Импорты здесь только типовые: файл исполняет `node --test` без сборки.
 */

import type { CdekCity, CdekPvz, CheckoutItem, DeliveryChoice, DeliveryReason, DeliveryType, Quote } from './checkout'
import { SHOP_CURRENCY, rateKind, type Locale, type RateKind, type ShopRates } from './i18n.ts'

/* ─── Страна ───────────────────────────────────────────────────────────── */

/**
 * Страны, где заказ оформляется на сайте: туда СДЭК возит тарифами «Посылка»
 * (136 — до пункта выдачи, 368 — до постамата, 137 — курьером), а по ним
 * админка и считает доставку. Это Россия и ЕАЭС.
 *
 * Узбекистан, Азербайджан и Таджикистан в списке стран витрины стоят зоной
 * СДЭК, но этих тарифов туда нет: форма заполнялась целиком, и отказ приходил
 * только расчётом в самом конце (аудит A-05). Турция, Испания и ОАЭ — вне СДЭК
 * вовсе, а почтового способа у магазина нет (A-04). В эти страны заказ пока
 * принимает менеджер.
 *
 * Решение временное — до того, как владелица выберет, чем и как платят в
 * остальных странах. Тогда меняется этот список, и только он: по нему
 * оформление показывает форму или блок «через менеджера», корзина пишет
 * доставку, а ручка заказа отказывает в остальных странах.
 */
const ONLINE_COUNTRIES: ReadonlySet<string> = new Set(['RU', 'BY', 'KZ', 'AM', 'KG'])

/** Оформляется ли заказ в эту страну на сайте. Код — ISO, прописными. */
export function servedOnline(country: string): boolean {
  return ONLINE_COUNTRIES.has(country)
}

/**
 * Подпись под итогом корзины и оформления.
 *
 * - `manager` — заказ в страну принимает менеджер (`servedOnline`): оплаты на
 *   сайте у неё нет, сумму и способ оплаты называет он. Раньше и здесь стояло
 *   «Банк спишет рубли…» — обещание списания картой, которого не будет (П3, З-1).
 * - `bank` — цены на витрине не в рублях (`foreignPrices`): банк спишет рубли и
 *   пересчитает их по своему курсу.
 * - `null` — подписи нет: заказ на сайте, цены в рублях.
 */
export type TotalNote = 'bank' | 'manager' | null

export function totalNote(country: string, foreignPrices: boolean): TotalNote {
  if (!servedOnline(country)) return 'manager'
  return foreignPrices ? 'bank' : null
}

/**
 * Что написать под ценой на карточке товара (сквозная проверка сдачи, Н-3).
 *
 * - `rate` — чей курс у справочной цены: ЦБ, магазина или запасной
 *   («ориентировочно»); та же подпись, что в корзине и на оформлении. Цена в
 *   рублях — подписи нет.
 * - `rub` — сумма в рублях рядом со справочной: `charge` — «оплата в рублях», её
 *   спишет банк; `list` — просто цена прайса: в страну через менеджера оплату и
 *   валюту согласует он, и «оплата в рублях» была бы обещанием, которого нет.
 * - `manager` — заказ в эту страну оформляет менеджер: сказать сразу, а не на
 *   оформлении.
 */
export type PriceNote = { rate: RateKind | null; rub: 'charge' | 'list' | null; manager: boolean }

export function priceNote(country: string, currency: string, rates?: ShopRates): PriceNote {
  const manager = !servedOnline(country)
  const rate = rateKind(currency, rates)
  // Валюта не из списка витрины — цена показана в рублях (`formatPrice`): второй суммы нет.
  if (currency === SHOP_CURRENCY || rate === null) return { rate: null, rub: null, manager }
  return { rate, rub: manager ? 'list' : 'charge', manager }
}

/* ─── Куда везти ───────────────────────────────────────────────────────── */

/**
 * Текст поля «Город», выбранный из подсказки город и пункт выдачи — одним
 * значением и вместе со страной, в которой выбраны. Подсказки ищутся в стране
 * покупателя, и Москва, выбранная до смены страны на Беларусь, ушла бы в заказ
 * с белорусскими ценами, а до смены на Испанию — СДЭК-курьером в Москву
 * (аудит A-18). Поэтому выбор действителен только в своей стране.
 */
export type Place = {
  country: string
  /** Что написано в поле. */
  input: string
  /** Город заказа; код есть только у выбранного из подсказки. */
  city: { name: string; code: number | null }
  pvzCode: string
}

export function emptyPlace(country: string): Place {
  return { country, input: '', city: { name: '', code: null }, pvzCode: '' }
}

/** Выбор для страны покупателя: страна сменилась — город, текст поля и пункт сброшены. */
export function placeIn(place: Place, country: string): Place {
  return place.country === country ? place : emptyPlace(country)
}

/** Правка поля. Любая снимает выбор: код был у выбранного названия, а не у того, что вышло теперь. */
export function typeCity(place: Place, input: string): Place {
  return { ...place, input, city: { name: input, code: null }, pvzCode: '' }
}

/**
 * Выбор подсказки. Пункт прежнего города к новому не относится.
 *
 * В поле встаёт название с регионом, а если среди подсказок (`among`) есть
 * одноимённый город того же региона — и с районом (`cityField`): «Октябрьских»
 * у СДЭК десятки, и голое название после выбора не говорило, который из них
 * выбран. В расчёт и заказ уходят название и код — без региона и района.
 */
export function pickCity(
  place: Place,
  item: Pick<CdekCity, 'name' | 'code' | 'region'> & { district?: string | null },
  among: readonly CityName[] = [],
): Place {
  return { ...place, input: cityField(item, among), city: { name: item.name, code: item.code }, pvzCode: '' }
}

/* ─── Подсказки города ─────────────────────────────────────────────────── */

/**
 * Разделитель названия и региона в подсказке и в поле. В названиях городов
 * СДЭК средней точки не бывает, поэтому по ней же поле и разбирается обратно
 * (`citySearch`).
 */
const CITY_SEP = ' · '

/**
 * Город подсказки: название, регион и район. Район необязателен — его отдаёт
 * админка с 04.11.2026 (`district`, docs/21 §3), а ответ старой админки и
 * сохранённые до того подсказки его не знают.
 */
type CityName = Pick<CdekCity, 'name' | 'region'> & { district?: string | null }

const fold = (s: string | null | undefined) => (s ?? '').trim().toLowerCase().replaceAll('ё', 'е')

/** «Октябрьский · Башкортостан»; регион, совпавший с названием (у Москвы и Петербурга СДЭК так и пишет), не повторяем. */
function withRegion(item: CityName): string {
  const region = item.region?.trim()
  return region && fold(region) !== fold(item.name) ? `${item.name}${CITY_SEP}${region}` : item.name
}

/**
 * Район словами — или `null`, когда он ничего не различает. «Городской округ»
 * сокращаем до «г.о.»: у СДЭК он у каждого второго посёлка, и в узкой подсказке
 * на 390 px длинный район уносил бы строку на третью. Район, который лишь
 * повторяет название («городской округ Краснодар» у Краснодара), не пишем.
 */
function districtText(item: CityName): string | null {
  const district = item.district?.trim()
  if (!district) return null
  const short = district.replace(/^городской округ\s+/i, 'г.о. ')
  const bare = short.replace(/^г\.\s?о\.\s*/i, '')
  return fold(bare) === fold(item.name) ? null : short
}

/**
 * Подсказка словами: «Октябрьский · Московская область · г.о. Люберцы».
 * Район нужен в списке: одноимённых посёлков в одной области у СДЭК десятки,
 * и по названию с регионом их не различить (docs/21 §3).
 */
export function cityLabel(item: CityName): string {
  const district = districtText(item)
  return district ? `${withRegion(item)}${CITY_SEP}${district}` : withRegion(item)
}

/**
 * Что встаёт в поле после выбора подсказки: название с регионом, как прежде, а
 * район — только когда среди подсказок (`among`) есть одноимённый город того
 * же региона. Иначе «Москва» превращалась бы в длинную строку без нужды, а
 * «Октябрьский · Московская область» не говорил бы, какой из двух выбран.
 */
export function cityField(item: CityName, among: readonly CityName[]): string {
  const twin = among.some(
    (other) =>
      other !== item &&
      fold(other.name) === fold(item.name) &&
      fold(other.region) === fold(item.region) &&
      fold(other.district) !== fold(item.district),
  )
  const district = twin ? districtText(item) : null
  return district ? `${withRegion(item)}${CITY_SEP}${district}` : withRegion(item)
}

/**
 * Что искать по тексту поля. После выбора в поле «Октябрьский · Башкортостан»;
 * покупатель стёр букву региона — ищем снова «Октябрьский», а не всю строку:
 * такой у СДЭК нет, и под полем встало бы «такого города нет».
 */
export function citySearch(input: string): string {
  const at = input.indexOf(CITY_SEP.trim())
  return (at < 0 ? input : input.slice(0, at)).trim()
}

/**
 * Подсказки без двойников. СДЭК отдаёт, например, два «Краснодарский ·
 * Краснодарский край» с разными кодами (живая проверка 04.11.2026). С 04.11
 * админка передаёт район (`district`), и одноимённые посёлки одного региона он
 * различает — такие остаются все, с районом в подсказке (`cityLabel`).
 * Сворачиваются только полные совпадения названия, региона и района (или
 * района нет у обоих): код покупателю ничего не говорит, и две одинаковые
 * строки выбрать осмысленно нельзя, поэтому остаётся первая — СДЭК ставит
 * крупный населённый пункт раньше.
 */
export function foldTwins<T extends CityName>(items: readonly T[]): T[] {
  const seen = new Set<string>()
  return items.filter((item) => {
    const key = `${fold(item.name)}|${fold(item.region)}|${fold(item.district)}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * Пример города в подсказке «введите по-русски, например …» и в пустом поле —
 * в стране покупателя: «Алматы» россиянину звучало странно (живая проверка
 * 04.11.2026). Названия — как их знает СДЭК, по-русски, на всех трёх
 * витринах: так их и надо вводить.
 */
const CITY_EXAMPLE: Readonly<Record<string, string>> = {
  RU: 'Москва',
  BY: 'Минск',
  KZ: 'Алматы',
  AM: 'Ереван',
  KG: 'Бишкек',
}

export function cityExample(country: string): string {
  return CITY_EXAMPLE[country] ?? CITY_EXAMPLE.RU
}

/* ─── Доставка в расчёте ───────────────────────────────────────────────── */

/** Выбор покупателя в форме. Код города есть только у выбранного из подсказки. */
export type DeliveryForm = { type: DeliveryType; cityCode: number | null; pvzCode: string }

/** Определена ли доставка настолько, чтобы просить админку её посчитать. */
export function deliveryReady(form: DeliveryForm): boolean {
  if (form.cityCode === null) return false
  return form.type === 'courier' || form.pvzCode !== ''
}

/**
 * Доставка так, как она уходит в расчёт и в заказ; `null` — пока не определена.
 * Название едет вместе с кодом для журнала заказа, считает админка по коду.
 */
export function deliveryChoice(form: DeliveryForm, cityName: string): DeliveryChoice | null {
  if (form.cityCode === null || !deliveryReady(form)) return null
  return {
    type: form.type,
    city: cityName.trim() || undefined,
    cityCode: form.cityCode,
    ...(form.type === 'pvz' ? { pvzCode: form.pvzCode } : {}),
  }
}

/**
 * Тело запроса расчёта — оно же его ключ.
 *
 * Расчёт верен только для того, о чём спрашивали, поэтому ответ хранится рядом
 * с этой строкой и показывается, лишь пока она совпадает с текущей. Строка, а
 * не объект, нужна и эффекту расчёта: пока покупатель печатает город, тело не
 * меняется, и запрос не уходит вовсе.
 *
 * `lang` — язык страницы: ручка сверяет позиции с каталогом этого языка
 * (пачка 9а+). У каждого языка свой срок кэша каталога, и по каталогу
 * другого языка товар, заведённый минуты назад, вышел бы «снятым с продажи».
 */
export function quoteBody(args: {
  items: CheckoutItem[]
  promoCode: string
  form: DeliveryForm
  cityName: string
  lang?: Locale
}): string {
  const delivery = deliveryChoice(args.form, args.cityName)
  return JSON.stringify({
    items: args.items,
    ...(args.promoCode ? { promoCode: args.promoCode } : {}),
    ...(delivery ? { delivery } : {}),
    ...(args.lang ? { lang: args.lang } : {}),
  })
}

/* ─── Поле «Город» ─────────────────────────────────────────────────────── */

/**
 * Ответ подсказок вместе с тем, на что он отвечает: текстом и страной поиска.
 * `failed` — запрос не удался (сеть, лимит, админка). Это не «города нет», и
 * говорить покупателю так нельзя. `wait` — отказ «слишком много запросов»
 * (429): через сколько секунд повторить; тогда под полем — это, а не «не
 * загрузился».
 */
export type CityHints = { q: string; country: string; items: CdekCity[]; failed: boolean; wait?: number }

/**
 * С какой длины ищем подсказки. Не три, как просится для экономии запросов:
 * в зоне СДЭК есть Ош — второй город Киргизии, — и с тремя буквами его было бы
 * не выбрать. Запросы бережёт задержка перед поиском, а не длина.
 */
export const CITY_MIN = 2

/**
 * Состояние поля:
 * `chosen` — выбран из подсказки; `typing` — пусто, одна буква или ответа на
 * этот текст ещё нет; `pick` — подсказки на экране, осталось выбрать;
 * `none` — у СДЭК такого города нет; `failed` — подсказки не загрузились.
 */
export type CityState = 'chosen' | 'typing' | 'pick' | 'none' | 'failed'

export function cityState(args: {
  query: string
  country: string
  cityCode: number | null
  hints: CityHints
}): CityState {
  if (args.cityCode !== null) return 'chosen'
  const q = args.query.trim()
  // Ответ на прежний текст или другую страну к делу не относится: свежий в пути.
  if (q.length < CITY_MIN || args.hints.q !== q || args.hints.country !== args.country) return 'typing'
  if (args.hints.failed) return 'failed'
  return args.hints.items.length ? 'pick' : 'none'
}

/**
 * Буквы есть, а кириллических нет. Живой СДЭК ищет города только по-русски:
 * «Moscow», «Almaty», «Minsk» дают пустой ответ, «Алматы» находится
 * (проверено 04.11.2026). Покупателю английской или арабской витрины «такого
 * города нет» солгало бы: город есть, его надо написать по-русски. Одна
 * кириллическая буква — уже попытка по-русски, и тогда пустой ответ значит
 * опечатку.
 */
export function notCyrillic(query: string): boolean {
  return /\p{L}/u.test(query) && !/\p{Script=Cyrillic}/u.test(query)
}

/**
 * Что писать под полем: ключ строки из `checkout` и `now` — показывать сразу,
 * не дожидаясь ухода из поля. Сразу — то, что отвечает на ввод («такого города
 * нет», «напишите по-русски», «список не загрузился»); «выберите из списка» —
 * как прочие ошибки формы, иначе она краснела бы с первой буквы.
 */
export function cityProblem(
  state: CityState,
  query = '',
): { text: 'badCity' | 'cityEmpty' | 'cityLatin' | 'cityFailed'; now: boolean } | null {
  switch (state) {
    case 'chosen':
      return null
    case 'none':
      return { text: notCyrillic(query) ? 'cityLatin' : 'cityEmpty', now: true }
    case 'failed':
      return { text: 'cityFailed', now: true }
    default:
      return { text: 'badCity', now: false }
  }
}

/* ─── Пункт выдачи ─────────────────────────────────────────────────────── */

/**
 * Блок «Пункт выдачи»: `city` — город ещё не выбран из списка; `loading` —
 * пункты этого города ещё не пришли; `failed` — не загрузились; `empty` — в
 * городе пунктов нет; `pick` — есть из чего выбрать; `chosen` — выбран.
 *
 * Различать нужно ради отказа на «Оформить»: «выберите пункт» уместно только
 * в `pick`. В городе без пунктов выбирать не из чего — там нужен переход на
 * курьера, а не вторая красная строка под «пунктов нет».
 */
export type PvzState = 'city' | 'loading' | 'failed' | 'empty' | 'pick' | 'chosen'

export function pvzState(args: {
  cityCode: number | null
  pvzCode: string
  /** Последний ответ о пунктах и город, на который он пришёл. */
  loaded: { city: number; points: unknown[]; failed: boolean } | null
}): PvzState {
  if (args.cityCode === null) return 'city'
  // Ответ по прежнему городу к делу не относится: свежий в пути.
  const fresh = args.loaded?.city === args.cityCode ? args.loaded : null
  if (!fresh) return 'loading'
  if (fresh.failed) return 'failed'
  if (!fresh.points.length) return 'empty'
  return args.pvzCode ? 'chosen' : 'pick'
}

/**
 * Сколько пунктов показывать сразу и сколько добавляет «Показать ещё». В
 * Москве у СДЭК 512 пунктов (живая проверка 04.11.2026): все разом — это
 * полтысячи радиокнопок в рамке высотой в пять, и свой пункт искали
 * прокруткой.
 */
export const PVZ_PAGE = 30

/** С какого числа пунктов над списком строка поиска. В городе с тремя пунктами она только мешает. */
export const PVZ_SEARCH_FROM = 10

/** Текст для сравнения: регистр, «ё», знаки препинания и лишние пробелы не важны. */
function plain(s: string): string {
  return fold(s)
    .replace(/[.,;:!?«»"'()[\]/\\№#–—-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Пункт для поиска: адрес, название, код и — с 04.11.2026 — ближайшее метро
 * (`metro` админки, docs/21 §3). Метро необязательно: в городах без метро и у
 * старой админки его нет.
 */
type PointText = Pick<CdekPvz, 'code' | 'name' | 'address'> & { metro?: string | null }

/**
 * Пункты, подходящие под строку поиска. Каждое слово запроса должно найтись в
 * адресе, названии, метро или коде пункта — в любом порядке: «братиславская
 * 14», «109451», «марьино», «братиславская выход 5». Пустая строка — все пункты.
 */
export function filterPoints<T extends PointText>(points: readonly T[], query: string): T[] {
  const words = plain(query).split(' ').filter(Boolean)
  if (!words.length) return [...points]
  return points.filter((p) => {
    const text = plain(`${p.address} ${p.name} ${p.metro ?? ''} ${p.code}`)
    return words.every((w) => text.includes(w))
  })
}

/**
 * Что видно в списке пунктов: подходящие под поиск, не больше `shown`.
 * Выбранный пункт виден всегда — первым, если поиск или предел его скрыли:
 * иначе выбор был бы, а отмеченной строки на экране — нет. `found` — сколько
 * подходит под поиск, `rest` — сколько из них ещё не показано.
 */
export function pvzView<T extends PointText>(args: {
  points: readonly T[]
  query: string
  shown: number
  chosen: string
}): { list: T[]; found: number; rest: number } {
  const found = filterPoints(args.points, args.query)
  const page = found.slice(0, Math.max(0, args.shown))
  const chosen = args.chosen ? args.points.find((p) => p.code === args.chosen) : undefined
  return {
    list: chosen && !page.includes(chosen) ? [chosen, ...page] : page,
    found: found.length,
    rest: found.length - page.length,
  }
}

/* ─── Строка «Доставка» ────────────────────────────────────────────────── */

/**
 * `city` — город не выбран из списка; `pvz` — город есть, пункта нет;
 * `pending` — доставка определена, расчёт на неё ещё не пришёл;
 * `unknown` — расчёт пришёл, а стоимости в нём нет: доставить туда админка не
 * может или расчёта не делала. Заказ не уходит (`blocked`), а рядом — «Попробовать
 * ещё раз», контакты и «Оформить через менеджера».
 */
/**
 * Причина отказа доставки из ответа админки (`delivery.reason`, пачка 16):
 * только две из договора, остальное и старая админка без поля — `null`.
 */
export function deliveryReasonOf(raw: unknown): DeliveryReason | null {
  return raw === 'package_limit' || raw === 'upstream' ? raw : null
}

export type DeliveryLine =
  | { kind: 'city' }
  | { kind: 'pvz' }
  | { kind: 'pending' }
  /** `reason` — почему СДЭК не посчитал, если админка назвала (пачка 16). */
  | { kind: 'unknown'; reason?: DeliveryReason }
  | { kind: 'free' }
  | { kind: 'cost'; amount: number }

/**
 * `quote` — расчёт ровно на текущий выбор (ключ совпал, см. `quoteBody`) или
 * `null`. Устаревший сюда не передают: иначе сразу после выбора города в строке
 * мелькнуло бы «Бесплатно» из расчёта без доставки.
 */
export function deliveryLine(
  form: DeliveryForm,
  quote: Pick<Quote, 'delivery' | 'deliveryTotal'> | null,
): DeliveryLine {
  if (form.cityCode === null) return { kind: 'city' }
  if (form.type === 'pvz' && !form.pvzCode) return { kind: 'pvz' }
  if (!quote) return { kind: 'pending' }
  if (!quote.delivery.available) return quote.delivery.reason ? { kind: 'unknown', reason: quote.delivery.reason } : { kind: 'unknown' }
  // Не считали (модуль СДЭК выключен): админка отдаёт 0 ₽ и `available: true`, и
  // это не «бесплатно» (docs/21 §2, Н13): заказ ушёл бы с доставкой, которую никто
  // не оплатил. Бесплатность по порогу или промокоду — `free`, от расчёта она не
  // зависит. Поля `calculated` нет — админка старее, судим, как раньше.
  if (quote.delivery.calculated === false && !quote.delivery.free) return { kind: 'unknown' }
  return quote.deliveryTotal === 0 ? { kind: 'free' } : { kind: 'cost', amount: quote.deliveryTotal }
}

/**
 * Строка «Доставка» на странице заказа. Ноль у заказа по договорённости — не
 * «бесплатно»: стоимость менеджер ещё не назвал или она в общей сумме (`manager`).
 * Обычный заказ с нулём расчёт уже прошёл — это бесплатная доставка.
 */
export function orderDeliveryCell(total: number, delivery: { arranged?: boolean }): 'free' | 'cost' | 'manager' {
  if (total !== 0) return 'cost'
  return delivery.arranged === true ? 'manager' : 'free'
}

/**
 * Что считать в расчёте. Заявка менеджеру доставку не считает — её назовёт он
 * (поиск тупиков 09.11). Покупательница выбрала город и нажала «через менеджера»
 * — раньше в сводке стояло «Доставка: через менеджера» и «Итого» уже с доставкой
 * или «доставку рассчитать не удалось» над заявкой. Город остаётся в форме:
 * «Вернуться к оформлению на сайте» посчитает заново.
 */
export function quoteForm(form: DeliveryForm, manager: boolean): DeliveryForm {
  return manager ? { ...form, cityCode: null } : form
}

/** Входит ли доставка в «Итого». Нет — подпись «Итого без доставки». */
export function totalHasDelivery(line: DeliveryLine): boolean {
  return line.kind === 'cost' || line.kind === 'free' || line.kind === 'pending'
}

/**
 * Называть ли на кнопке оформления сумму списания — только когда доставка
 * посчитана (или бесплатна) и вошла в итог. До выбора города кнопка называла
 * итог без доставки — «Перейти к оплате · 1 290 ₽», а спишут 1 640 ₽ (П3, З-4).
 */
export function chargeOnButton(line: DeliveryLine): boolean {
  return line.kind === 'cost' || line.kind === 'free'
}
