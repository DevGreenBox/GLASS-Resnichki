/**
 * Поиск по каталогу. Один матчер на всю витрину: панель в шапке, подсказки
 * в каталоге и сам отбор в сетке ищут одинаково — иначе ссылка «показать все
 * результаты» приводила бы на страницу, где найдено меньше, чем в подсказках.
 *
 * Данных мало (десятки позиций), поэтому это простой перебор без индекса.
 * Каталог приходит из админки и передаётся параметром — своего у поиска нет.
 */

import { isSet, type Product } from './catalog.ts'
import { curlSearchForms, formatLength, type Locale } from './i18n.ts'

/* Длина хранится по-русски («11 мм», «микс 8–13 мм»), поэтому в строку поиска
   кладём и исходник, и локализованный вид: «11 mm» тоже должно находиться.
   Изгиб — вместе со словом: подсказка обещает поиск по изгибу, и «изгиб C» не
   находил ничего, даже когда изгиб есть (З-3). «—» значит «не указано» и не ищется. */
function haystack(p: Product, lang: Locale): string {
  return [
    p.name[lang],
    p.summary[lang],
    ...p.variants.flatMap((v) => [
      ...(isSet(v.length) ? [v.length, formatLength(v.length, lang)] : []),
      ...(isSet(v.curl) ? [v.curl, ...curlSearchForms(v.curl, lang)] : []),
    ]),
  ]
    .join(' ')
    .toLocaleLowerCase(lang)
}

/** `needle` ожидается уже обрезанным и в нижнем регистре — так зовёт каталог. */
export function matchProduct(p: Product, needle: string, lang: Locale): boolean {
  return needle === '' || haystack(p, lang).includes(needle)
}

/** Каталог передаётся снаружи: он приходит из админки, а не лежит в файле. */
export function searchProducts(
  products: Product[],
  query: string,
  lang: Locale,
  limit?: number,
): Product[] {
  const needle = query.trim().toLocaleLowerCase(lang)
  if (needle === '') return []
  const found = products
    .filter((p) => matchProduct(p, needle, lang))
    .sort((a, b) => a.rank - b.rank)
  return limit === undefined ? found : found.slice(0, limit)
}
