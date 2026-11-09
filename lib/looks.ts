import { curlsOf, type Product } from './catalog.ts'
import { formatCurl, type Locale } from './i18n.ts'

/**
 * Образы — эффект вместо артикула.
 *
 * Покупательница выбирает не «микс 8–13 мм, изгиб C», а результат: мягкий,
 * воздушный, вытянутый, плотный. Образ — это именованный набор значений
 * фильтра, и больше ничего: своей сущности в каталоге у него нет, товар в
 * него не «кладут». Поэтому смена ассортимента не ломает блок — меняются
 * только строки длин ниже, а разметка, счётчики и ссылки пересчитываются;
 * образ, под который в каталоге не осталось товаров, не показывается вовсе
 * (`visibleLooks`).
 *
 * Один источник на две страницы: главная показывает образы сеткой, каталог —
 * лентой и своими счётчиками. Раньше таблица лежала внутри HomeBlocks, и
 * второе место её использования означало бы вторую копию.
 *
 * Названия и описания живут в CONTENT[lang].blocks.looks — там же, где весь
 * остальной текст витрины, и в том же порядке, что и здесь.
 */
export type Look = {
  /** Кадр для плитки. Пустая строка — фотографии нет, плитка честно пустая. */
  image: string
  /** Значения фильтра «длина», ровно как они записаны в данных товара. */
  length: string[]
}

export const LOOKS: Look[] = [
  { image: '/media/catalog/basic-curl-c-baby-8-1.jpg', length: ['8 мм', '11 мм'] },
  {
    image: '/media/catalog/individual-eyelashes-1.jpg',
    /* «микс 8–14 мм» — та длина, что образ сам называет в подписи
       (`blocks.looks[1].spec`); без неё образ не находил ничего, хотя товары
       с ней в каталоге есть (аудит E-03). */
    length: ['микс 8–14 мм', 'микс 8–13 мм', 'микс 11–14 мм', 'микс 8–16 мм', 'микс 10–18 мм'],
  },
  { image: '/media/catalog/classic-curl-c-inspiration-14-1.jpg', length: ['14 мм'] },
  {
    image: '/media/catalog/reusable-mega-voluminous-flamboyance-1.jpg',
    length: ['лента', 'микс 10–14 мм'],
  },
]

/**
 * Длины образа, которые есть в продаже прямо сейчас.
 *
 * В `LOOKS` записан весь набор длин, под который образ задуман, включая те, что
 * сняты с продажи. Плашки каталога рисуются из адреса, поэтому WISPY показывал
 * «микс 8–13», «8–16» и «10–18 мм», которых в каталоге нет (З-4), а адрес был
 * длинным и нечитаемым. Решает живой каталог, как и в `visibleLooks`.
 */
export function lookLengths(products: Product[], look: Look): string[] {
  const onSale = new Set(
    products.filter((p) => p.category === 'lashes').flatMap((p) => p.variants.map((v) => v.length)),
  )
  return look.length.filter((l) => onSale.has(l))
}

/** Параметры каталога для образа. Те же ключи, что читает CatalogView. */
export function lookQuery(products: Product[], look: Look): URLSearchParams {
  return new URLSearchParams({ category: 'lashes', length: lookLengths(products, look).join(',') })
}

/**
 * Сколько товаров попадёт под образ.
 *
 * Считается по тем же данным и тем же правилом, что и сетка каталога, —
 * иначе число под плиткой обещало бы одно, а переход показывал другое.
 */
export function lookCount(products: Product[], look: Look): number {
  return products.filter((p) => inLook(p, look)).length
}

/** Попадает ли товар под образ: ресницы, и хотя бы один вариант нужной длины. */
function inLook(p: Product, look: Look): boolean {
  return p.category === 'lashes' && p.variants.some((v) => look.length.includes(v.length))
}

/**
 * Образ, который стоит показать: его номер в `LOOKS` и `blocks.looks`, число
 * товаров, кадр и изгибы его товаров по данным админки.
 */
export type ShownLook = { index: number; look: Look; count: number; image: string; curls: string[] }

/**
 * Подпись образа: характеристика из текстов и изгиб из каталога.
 *
 * Изгиба в текстах витрины нет намеренно. Плитка обещала «изгиб C», а в данных
 * его нет: поиск «изгиб C» приводил к нулю (З-3). Заполнят в админке — допишется
 * сам, и ровно то, что записано у товаров образа.
 */
export function lookSpec(spec: string, curls: readonly string[], lang: Locale): string {
  return curls.length > 0 ? `${spec} · ${formatCurl(curls, lang)}` : spec
}

/**
 * Образы, под которые в каталоге есть товары (аудит E-03).
 *
 * Длины образов зашиты здесь, а ассортимент живёт в админке и меняется без
 * правки витрины. Образ, который ничего не находит, — тупик: плитка обещает
 * выбор, а переход даёт «Ничего не нашлось». Поэтому решает живой каталог:
 * ноль товаров — образа на витрине нет, ни на главной, ни в каталоге.
 *
 * Кадр — фотография первого по порядку «популярных» товара образа: съёмка
 * снятой с продажи линейки под образом обещала бы товар, которого нет. У
 * товаров образа ни одной фотографии — остаётся собственный кадр образа.
 */
export function visibleLooks(products: Product[]): ShownLook[] {
  return LOOKS.flatMap((look, index) => {
    const matched = products.filter((p) => inLook(p, look)).sort((a, b) => a.rank - b.rank)
    if (matched.length === 0) return []
    const image = matched.find((p) => p.images[0])?.images[0] ?? look.image
    const ofLook = matched.map((p) => ({ ...p, variants: p.variants.filter((v) => look.length.includes(v.length)) }))
    return [{ index, look, count: matched.length, image, curls: curlsOf(ofLook) }]
  })
}
