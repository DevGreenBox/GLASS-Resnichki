/**
 * Доставка на оформлении: когда её отдавать в расчёт и что писать в строке
 * «Доставка» и под полем «Город». Чистые функции без React — правило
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
 * Что писать под полем: ключ строки из `checkout` и `now` — показывать сразу,
 * не дожидаясь ухода из поля. Сразу — то, что отвечает на ввод («такого города
 * нет», «список не загрузился»); «выберите из списка» — как прочие ошибки
 * формы, иначе она краснела бы с первой буквы.
 */
export function cityProblem(
  state: CityState,
): { text: 'badCity' | 'cityEmpty' | 'cityFailed'; now: boolean } | null {
  switch (state) {
    case 'chosen':
      return null
    case 'none':
      return { text: 'cityEmpty', now: true }
    case 'failed':
      return { text: 'cityFailed', now: true }
    default:
      return { text: 'badCity', now: false }
  }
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
