/**
 * Позиции заказа: что пришло из браузера и что о них ответил расчёт админки.
 * Правила без сети и без React — их исполняет `node --test`, а берут ручки
 * расчёта и заказа (сервер) и оформление (браузер). Импорты только типовые.
 */

import type { ApiErrorCode, CheckoutItem } from './checkout'

/* ─── Разбор того, что пришло из браузера ──────────────────────────────────
   Браузеру не доверяем: позиции сверяем с каталогом витрины (чужой slug до
   админки не доходит), количество зажимаем. */

const MAX_ITEMS = 50
/** Длиннее slug-а у товара не бывает; длинная строка — мусор, а не позиция. */
const SLUG_MAX = 200

/**
 * Позиции из тела запроса.
 *
 * `bad-request` — тело не той формы: не список, пусто, больше `MAX_ITEMS`,
 * позиция без slug или с количеством вне 1…99. Это наша ошибка, а не
 * покупателя.
 *
 * `unknown` — форма верна, но этих slug-ов в каталоге витрины нет. Раньше это
 * был тот же 400, и покупатель на оформлении читал «Магазин не принял заказ:
 * проверьте контакты и адрес» — ещё до нажатия «Оформить» и без слова о том,
 * какая позиция виновата (аудит A-11, сценарий В: товар сняли, и серверный
 * кэш каталога обновился раньше страницы в браузере). Что ответить, решает
 * `itemsRefusal`: снятая позиция — «снято с продажи», несчитанная — «не
 * дочитали».
 */
export type ParsedItems =
  | { ok: true; items: CheckoutItem[] }
  | { ok: false; code: 'bad-request' }
  | { ok: false; code: 'unknown'; slugs: string[] }

export function parseItems(raw: unknown, catalog: readonly { slug: string }[]): ParsedItems {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ITEMS) return { ok: false, code: 'bad-request' }
  const items: CheckoutItem[] = []
  const unknown: string[] = []
  for (const r of raw) {
    const o = (typeof r === 'object' && r !== null ? r : {}) as Record<string, unknown>
    const slug = typeof o.slug === 'string' ? o.slug : ''
    const sku = typeof o.sku === 'string' ? o.sku : ''
    const qty = Math.trunc(Number(o.qty))
    if (!slug || slug.length > SLUG_MAX || !Number.isFinite(qty) || qty < 1 || qty > 99) {
      return { ok: false, code: 'bad-request' }
    }
    if (catalog.some((p) => p.slug === slug)) items.push({ slug, sku, qty })
    else unknown.push(slug)
  }
  if (unknown.length) return { ok: false, code: 'unknown', slugs: [...new Set(unknown)] }
  return { ok: true, items }
}

/**
 * Позиции не разобрались → ответ ручки.
 *
 * `fate` — что снимок каталога знает о slug-е (lib/catalog-snapshot,
 * `slugFate`). Снятые (`gone`: список и их карточки прочитаны, а товара нет) —
 * 422 `unavailable` с этими slug-ами, и оформление называет их по именам,
 * даже если рядом есть несчитанные: про снятые это правда, и убрать их
 * можно уже сейчас. Только несчитанные (`unread`, аудит E-05) — «магазин не
 * ответил» (502) с повтором: назвать их снятыми было бы неправдой. Раньше
 * неполнота снимка решала за все позиции разом: одна сломанная карточка
 * превращала «снято» по любой позиции в 502 (пачка 9а+).
 */
export function itemsRefusal(
  parsed: Exclude<ParsedItems, { ok: true }>,
  fate: (slug: string) => 'read' | 'unread' | 'gone',
): { code: ApiErrorCode; status: number; slugs?: string[] } {
  if (parsed.code === 'bad-request') return { code: 'bad-request', status: 400 }
  const gone = parsed.slugs.filter((slug) => fate(slug) === 'gone')
  if (gone.length) return { code: 'unavailable', status: 422, slugs: gone }
  return { code: 'upstream', status: 502 }
}

/* ─── Ответ расчёта о позициях ─────────────────────────────────────────── */

/** Позиции снятые с продажи: товар или вариант выключили или удалили в админке. */
const GONE_CODES = new Set(['inactive', 'product_not_found', 'variant_not_found'])

/**
 * Почему расчёт не даёт оформить (`fulfillable: false`) — по позициям.
 *
 * `issues[].index` — номер позиции в `items` запроса расчёта (docs/21 §2
 * админки). `stock` — не хватает остатка (`out_of_stock`): уменьшить
 * количество или убрать. `gone` — сняты с продажи (`inactive`,
 * `product_not_found`, `variant_not_found`): уменьшение не поможет, только
 * убрать. Раньше на любую причину писалось «часть позиций разобрали —
 * уменьшите количество», без названий (аудит A-11). Сколько осталось, админка
 * не говорит — только код, и «осталось N» витрина не пишет.
 *
 * Значения — slug-и, без повторов: один товар двумя вариантами назван один
 * раз. Номер вне корзины или незнакомый код — `other`: тогда общий текст.
 * Сколько осталось (с пачки 10б админки — `issues[].available`) — `stockLeft`.
 */
export function quoteIssues(
  issues: readonly { index: number; code: string }[],
  items: readonly { slug: string }[],
): { stock: string[]; gone: string[]; other: boolean } {
  const stock = new Set<string>()
  const gone = new Set<string>()
  let other = false
  for (const issue of issues) {
    const item = items[issue.index]
    if (!item) other = true
    else if (issue.code === 'out_of_stock') stock.add(item.slug)
    else if (GONE_CODES.has(issue.code)) gone.add(item.slug)
    else other = true
  }
  return { stock: [...stock], gone: [...gone], other }
}

/**
 * Сколько единиц можно заказать — по позициям без остатка (пачка 10г, Н5):
 * с пачки 10б админка у `out_of_stock` отдаёт `available` — сколько этого
 * товара или варианта можно заказать всего, на все строки корзины с ним
 * (docs/21 §2). Витрина пишет «Нет в наличии: Ресницы (осталось 2 шт.)»
 * вместо «уменьшите количество» вслепую.
 *
 * Ключ — slug, как у `quoteIssues`. Число — только когда оно однозначно:
 * у товара одна строка без остатка и админка назвала остаток больше нуля.
 * Ноль — «нет совсем»: числа не пишем, текст «нет в наличии» и так верен.
 * Один товар двумя вариантами — остаток у каждого свой, а название в тексте
 * одно (С-3): числа не пишем, чтобы не назвать чужое.
 */
export function stockLeft(
  issues: readonly { index: number; code: string; available?: number }[],
  items: readonly { slug: string }[],
): Record<string, number> {
  const seen = new Map<string, number | null>()
  for (const issue of issues) {
    const item = items[issue.index]
    if (!item || issue.code !== 'out_of_stock') continue
    const n = typeof issue.available === 'number' && Number.isFinite(issue.available) ? Math.floor(issue.available) : null
    seen.set(item.slug, seen.has(item.slug) ? null : n)
  }
  const left: Record<string, number> = {}
  for (const [slug, n] of seen) if (n !== null && n > 0) left[slug] = n
  return left
}
