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

import type { CdekCity, CheckoutItem, DeliveryChoice, DeliveryType, Quote } from './checkout'

/* ─── Страна ───────────────────────────────────────────────────────────── */

/**
 * Страны, где заказ оформляется на сайте: туда СДЭК возит тарифами «Посылка»
 * (136 — до пункта выдачи, 137 — курьером), а по ним админка и считает
 * доставку. Это Россия и ЕАЭС.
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

/** Выбор подсказки. Пункт прежнего города к новому не относится. */
export function pickCity(place: Place, item: Pick<CdekCity, 'name' | 'code'>): Place {
  return { ...place, input: item.name, city: { name: item.name, code: item.code }, pvzCode: '' }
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
 */
export function quoteBody(args: {
  items: CheckoutItem[]
  promoCode: string
  form: DeliveryForm
  cityName: string
}): string {
  const delivery = deliveryChoice(args.form, args.cityName)
  return JSON.stringify({
    items: args.items,
    ...(args.promoCode ? { promoCode: args.promoCode } : {}),
    ...(delivery ? { delivery } : {}),
  })
}

/* ─── Поле «Город» ─────────────────────────────────────────────────────── */

/**
 * Ответ подсказок вместе с тем, на что он отвечает: текстом и страной поиска.
 * `failed` — запрос не удался (сеть, лимит, админка). Это не «города нет», и
 * говорить покупателю так нельзя.
 */
export type CityHints = { q: string; country: string; items: CdekCity[]; failed: boolean }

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

/* ─── Строка «Доставка» ────────────────────────────────────────────────── */

/**
 * `city` — город не выбран из списка; `pvz` — город есть, пункта нет;
 * `pending` — доставка определена, расчёт на неё ещё не пришёл;
 * `unknown` — расчёт пришёл, а доставить туда админка не может.
 */
export type DeliveryLine =
  | { kind: 'city' }
  | { kind: 'pvz' }
  | { kind: 'pending' }
  | { kind: 'unknown' }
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
  if (!quote.delivery.available) return { kind: 'unknown' }
  return quote.deliveryTotal === 0 ? { kind: 'free' } : { kind: 'cost', amount: quote.deliveryTotal }
}

/** Входит ли доставка в «Итого». Нет — подпись «Итого без доставки». */
export function totalHasDelivery(line: DeliveryLine): boolean {
  return line.kind === 'cost' || line.kind === 'free' || line.kind === 'pending'
}
