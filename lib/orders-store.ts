/**
 * Ключи к оформленным заказам — в браузере покупателя.
 *
 * Админка отдаёт `accessToken` один раз, при создании заказа, и больше его
 * никому не показывает: по нему открывается статус заказа без регистрации.
 * Кабинета у витрины нет (гостевое оформление), поэтому хранить токен может
 * только сам браузер — рядом с корзиной и избранным, в localStorage.
 *
 * Это не замена ссылке из письма: письмо приходит с номером и токеном в
 * адресе и работает с любого устройства. Хранилище закрывает другой случай —
 * вернуться к заказу с того же устройства, ничего не вводя.
 */

import type { Locale } from './i18n'

const KEY = 'glass.orders.v1'
/** Больше десяти последних заказов в браузере держать незачем. */
const LIMIT = 10

/**
 * Запасная память на время жизни вкладки — когда хранилище браузера
 * запрещено (строгие настройки cookie, часть встроенных браузеров) или
 * переполнено. Без неё ключ из ссылки письма терялся сразу: страница убирает
 * его из адреса, перечитывает заказ уже без него и пишет «оформлен в другом
 * браузере», а кнопка «Оплатить» без ключа не работала вовсе (аудит B-13).
 * Переходы внутри сайта вкладку не перезагружают, поэтому ключ доживает и до
 * «заказ принят» после оформления.
 */
const memory = new Map<string, { token: string; at: number; country?: string; lang?: Locale; option?: string }>()

/**
 * `country` — страна, с которой заказ оформляли. Способы онлайн-оплаты у
 * каждой страны свои (docs/35 §5-тер админки), и «Оплатить» на странице
 * заказа должно предложить и запросить у админки способ той же страны. Сначала
 * смотрим страну в заказе админки (lib/order-facts, `orderCountryOf`), а это —
 * запас: админка старее или в заказе страны нет. Ни там, ни тут — заказ
 * платится без страны, по правилу «остальных стран».
 *
 * `lang` — язык витрины, на котором заказ оформляли. Ссылка из письма ведёт
 * на `/orders/<номер>` без языка, и сервер выбирает его по заголовку браузера;
 * страница заказа по `lang` переводит покупателя на язык заказа (`orderLang`).
 * Языка в заказе админки тоже нет — на другом устройстве остаётся язык браузера.
 *
 * `option` — вариант оплаты, выбранный на оформлении (пачка 11: `card_rub`,
 * `card_usd`, `card_eur`): «Оплатить заново» начинает с него, если оплату ещё
 * не начинали (ссылку не выдали). Начинали — вариант известен по валюте
 * оплаты в заказе админки, и он важнее.
 */
export type SavedOrder = { number: string; token: string; at: number; country?: string; lang?: Locale; option?: string }

/** Код варианта оплаты по форме договора — как `isOptionId` в lib/pay-options (импорт здесь — только типы). */
function isOption(v: unknown): v is string {
  return typeof v === 'string' && /^(card|sbp)_[a-z]{3}$/.test(v)
}

/**
 * Языки витрины — для проверки того, что лежит в хранилище. Список свой, а
 * не `LOCALES` из lib/i18n: файл исполняет `node --test` без сборки, и брать
 * из соседнего модуля можно только типы. Расходиться спискам не даёт тип —
 * без нового языка здесь `Record<Locale, true>` не соберётся.
 */
const LANGS: Record<Locale, true> = { ru: true, en: true, ar: true }

function isLang(v: unknown): v is Locale {
  return typeof v === 'string' && Object.hasOwn(LANGS, v)
}

function read(): SavedOrder[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const list: unknown = JSON.parse(raw)
    if (!Array.isArray(list)) return []
    return list.filter(
      (o): o is SavedOrder =>
        typeof o?.number === 'string' && typeof o?.token === 'string' && Boolean(o.number),
    )
  } catch {
    // Приватный режим, повреждённое или недоступное хранилище.
    return []
  }
}

export function saveOrder(number: string, token: string, country?: string, lang?: Locale, option?: string): void {
  if (!number || !token) return
  const saved = read()
  // Ссылка из письма приходит без страны, языка и варианта оплаты: сохранённые
  // при оформлении повторное сохранение ключа не стирает.
  const before = saved.find((o) => o.number === number)
  const known = country || memory.get(number)?.country || before?.country
  const said = [lang, memory.get(number)?.lang, before?.lang].find(isLang)
  const chose = [option, memory.get(number)?.option, before?.option].find(isOption)
  const place = {
    ...(known ? { country: known } : {}),
    ...(said ? { lang: said } : {}),
    ...(chose ? { option: chose } : {}),
  }
  // Время — первого знакомства браузера с заказом, а не последнего сохранения
  // ключа: открытая ссылка из письма не делает недельный заказ «только что
  // оформленным» в блоке на пустой корзине (`recentOrders`).
  const first = before?.at ?? memory.get(number)?.at
  const at = typeof first === 'number' && Number.isFinite(first) ? first : Date.now()
  memory.set(number, { token, at, ...place })
  try {
    const next = [{ number, token, at, ...place }, ...saved.filter((o) => o.number !== number)]
    localStorage.setItem(KEY, JSON.stringify(next.slice(0, LIMIT)))
  } catch {
    /* не сохранилось — до закрытия вкладки ключ держит `memory`, дальше — ссылка из письма */
  }
}

export function orderToken(number: string): string | null {
  return memory.get(number)?.token ?? read().find((o) => o.number === number)?.token ?? null
}

/** Страна, с которой заказ оформляли в этом браузере; нет — `null`. */
export function orderCountry(number: string): string | null {
  const country = memory.get(number)?.country ?? read().find((o) => o.number === number)?.country
  return typeof country === 'string' && country ? country : null
}

/** Язык витрины, на котором заказ оформляли в этом браузере; нет или не наш — `null`. */
export function orderLang(number: string): Locale | null {
  const lang = memory.get(number)?.lang ?? read().find((o) => o.number === number)?.lang
  return isLang(lang) ? lang : null
}

/** Вариант оплаты, выбранный на оформлении в этом браузере; нет или не по форме — `null`. */
export function orderOption(number: string): string | null {
  const option = memory.get(number)?.option ?? read().find((o) => o.number === number)?.option
  return isOption(option) ? option : null
}

export function lastOrder(): SavedOrder | null {
  return read()[0] ?? null
}

/* ─── «Ваш заказ оформлен» ─────────────────────────────────────────────── */

/**
 * Сколько заказ считается свежим для блока «Ваш заказ оформлен»: сутки.
 * Неоплаченный онлайн-заказ админка сама отменяет через два часа, но ссылка
 * на заказ полезна и после: там видно, что с ним стало.
 */
export const RECENT_MS = 24 * 60 * 60 * 1000
/** Больше трёх заказов блок не называет: это подсказка, а не кабинет. */
const RECENT_LIMIT = 3

/**
 * Свежие заказы — сначала последний (аудит B-07).
 *
 * «Назад» со страницы банка перезагружает оформление: страницы витрины идут с
 * `no-store`, и Chrome в bfcache их не кладёт. Корзина к этому времени уже
 * пуста — заказ создан, — и вместо пути к нему покупатель видел «Корзина
 * пуста». Пустая корзина и оформление называют свежие заказы этого браузера
 * и ведут на их страницы: там «Оплатить» и статус.
 */
export function pickRecent(list: readonly SavedOrder[], now: number, maxAge = RECENT_MS): SavedOrder[] {
  return list
    .filter((o) => typeof o.at === 'number' && Number.isFinite(o.at) && now - o.at <= maxAge)
    .sort((a, b) => b.at - a.at)
    .slice(0, RECENT_LIMIT)
}

/**
 * Свежие заказы браузера: из хранилища и — когда оно запрещено — из памяти
 * вкладки. Читает localStorage: звать только в браузере, после монтирования.
 */
export function recentOrders(now = Date.now()): SavedOrder[] {
  const saved = read()
  const onlyHere = [...memory]
    .filter(([number]) => !saved.some((o) => o.number === number))
    .map(([number, o]) => ({ number, ...o }))
  return pickRecent([...saved, ...onlyHere], now)
}

/* ─── «Мои заказы» ─────────────────────────────────────────────────────── */

/**
 * Все заказы браузера для страницы «Мои заказы» (аудит E-04): сначала
 * последний, без отсечки по суткам — это список, а не напоминание. Один номер
 * дважды (хранилище и память вкладки) — одной строкой; время не число
 * (испорченное хранилище) — в конце: номер и ссылка от этого не портятся.
 */
export function pickOrders(list: readonly SavedOrder[]): SavedOrder[] {
  const when = (o: SavedOrder) => (typeof o.at === 'number' && Number.isFinite(o.at) ? o.at : -Infinity)
  const seen = new Set<string>()
  return [...list]
    .sort((a, b) => when(b) - when(a))
    .filter((o) => {
      if (seen.has(o.number)) return false
      seen.add(o.number)
      return true
    })
    .slice(0, LIMIT)
}

/**
 * Заказы браузера: из хранилища и — когда оно запрещено — из памяти вкладки.
 * Читает localStorage: звать только в браузере, после монтирования.
 */
export function browserOrders(): SavedOrder[] {
  const saved = read()
  const onlyHere = [...memory]
    .filter(([number]) => !saved.some((o) => o.number === number))
    .map(([number, o]) => ({ number, ...o }))
  return pickOrders([...saved, ...onlyHere])
}
