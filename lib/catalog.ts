/**
 * Каталог витрины: типы, рубрики и то, чего в админке может не быть.
 *
 * 🔴 ДАННЫХ ТОВАРОВ ЗДЕСЬ БОЛЬШЕ НЕТ. Источник каталога — админка Admik
 * (Storefront API, `lib/admik-catalog.ts`): завели или поправили товар в
 * админке — он появился на витрине. Раньше массив товаров лежал прямо в этом
 * файле, и правки в админке на сайт не попадали вовсе.
 *
 * Что осталось и почему:
 *
 *   1. ТИПЫ (`Product`, `Variant`, `Category`, `Badge`) — форма, в которой
 *      витрина разговаривает о товаре. Их читают двадцать компонентов, и
 *      `lib/admik-catalog.ts` приводит ответ админки именно к ним.
 *   2. РУБРИКИ (`CATEGORIES`, `COLLECTION_SLUGS`) — решение витрины о том, как
 *      разложен каталог. Названия рубрик живут в `lib/content.ts` на трёх
 *      языках; админка названия категорий не переводит, поэтому брать их
 *      оттуда значило бы показать русское «Инструменты» на арабской витрине.
 *   3. ЛОКАЛЬНЫЕ ФОТО (`LOCAL_PHOTOS`) — съёмка бренда, разобранная и
 *      приведённая к товарному виду до появления админки. В медиа Admik её
 *      пока нет ни у одного товара, а выдумывать кадры нельзя. Правило:
 *      фотографии из админки важнее; локальные подхватываются только там, где
 *      админка не дала ни одной; нет ни тех, ни других — честная заглушка
 *      `PhotoBlank`. Загрузят съёмку в админку — локальные перестанут
 *      использоваться сами, без правки кода.
 *   4. ПУСТОЕ ИЗ АДМИНКИ (`isSet`, `variantLabel`, `lineName`, `dropBlanks`,
 *      `productLd`) — чего в админке не указали, того на витрине нет: ни
 *      «Изгиб —», ни «— ОПИСАНИЕ —», ни «, изгиб —» в строке заказа.
 */

import type { Locale } from './i18n'

/**
 * Рубрики каталога. Совпадают со slug-ами категорий в админке
 * (`lashes`, `care`, `tools`) — это и есть точка стыковки: товар попадает в
 * рубрику витрины, если в админке он привязан к категории с таким slug.
 *
 * Товар из категории, которой витрина не знает, остаётся с `category: null`:
 * он виден в каталоге и в поиске, но ни в одну рубрику не приписан. Приписать
 * его наугад — значит соврать, а спрятать — потерять товар, который продаётся.
 */
export const CATEGORIES = ['lashes', 'care', 'tools'] as const
export type Category = (typeof CATEGORIES)[number]

/**
 * Плашка на карточке. `hit` — «Рекомендуемый/Хит» админки (`isFeatured`),
 * `new` — её же «Новинка» (`isNew`, админка считает её сама по дате и ручному
 * флагу). Скидка плашкой не считается: её рисует процент из цен.
 */
export type Badge = 'hit' | 'new'

export type Variant = {
  sku: string
  /** Длина в миллиметрах или «микс». `UNSET` — в админке не указана. */
  length: string
  /** Изгиб: C, D, CC. `UNSET` — в админке не указан. */
  curl: string
  inStock: boolean
}

/**
 * Длина или изгиб, которых в админке нет. Этой меткой их отдаёт
 * `lib/admik-catalog`: фильтры её не предлагают, подписи не печатают.
 */
export const UNSET = '—'

/** Указано ли значение длины или изгиба: пустое и `UNSET` — нет. */
export function isSet(value: string): boolean {
  const v = value.trim()
  return v !== '' && v !== UNSET
}

/**
 * Изгибы, указанные в админке у этих товаров: по порядку, без повторов.
 *
 * Пустой список — изгиба в данных нет, и витрина о нём молчит: ни колонки в
 * подборе, ни слова в подсказке поиска (З-3). Заполнят в админке — всё
 * появится само, правка витрины не нужна.
 */
export function curlsOf(products: Product[]): string[] {
  return [...new Set(products.flatMap((p) => p.variants.map((v) => v.curl)))]
    .filter(isSet)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
}

/**
 * Значения фильтра из адреса — только те, что есть в каталоге.
 *
 * Адрес живёт дольше ассортимента: старая ссылка, закладка или письмо приводят
 * с длиной, которой больше нет в продаже. Такая длина не должна становиться
 * плашкой (З-4) и не должна давать «Ничего не нашлось» при живых товарах.
 */
export function knownValues(raw: string | null, options: readonly string[]): string[] {
  return [...new Set((raw ?? '').split(','))].filter((v) => options.includes(v))
}

/**
 * Подпись варианта: «11 мм · C». Чего в админке нет, того в подписи нет —
 * «микс 8–14 мм · —» в корзине и в письме менеджеру читалось как сбой, а не
 * как «изгиб не указан». Не указано ничего — пустая строка, и подпись не
 * рисуют вовсе. `length` — уже на языке страницы (`formatLength`).
 */
export function variantLabel(length: string, curl: string): string {
  return [length, curl].filter(isSet).join(' · ')
}

export type Product = {
  /**
   * Ключ товара для корзины, избранного и истории просмотра. Это slug: он
   * есть и в списке, и в карточке API, не меняется при правках товара и
   * ничего не раскрывает. Внутренние uuid админки в браузер не уезжают —
   * заказ собирает сервер (`lib/admik.ts`, `resolveItems`).
   */
  id: string
  slug: string
  name: Record<Locale, string>
  /** Строка под названием на карточке. Пустая — значит её нет, см. admik-catalog. */
  summary: Record<Locale, string>
  description: Record<Locale, string>
  /** Рубрика витрины или `null`, если товар лежит в чужой категории админки. */
  category: Category | null
  /** Цена в рублях — базовая валюта прайса. Пересчёт на клиенте. */
  price: number
  oldPrice?: number
  /** Процент скидки. Считает админка по паре цен — витрина не пересчитывает. */
  discount?: number
  badge?: Badge
  images: string[]
  variants: Variant[]
  /** Порядок в сортировке «популярные»: сначала хиты, дальше порядок админки. */
  rank: number
}

/**
 * Съёмка бренда в `public/media/catalog`, по slug товара.
 *
 * Список явный, а не обход каталога файлов: витрина собирается в standalone, и
 * чтение `public` в рантайме зависит от того, доехала ли папка рядом с
 * сервером. Здесь же видно, у каких позиций кадров нет вовсе — это та самая
 * дыра, которую видно и в интерфейсе.
 *
 * Без кадров остались `lash-remover`, `lash-primer`, `tweezers-straight`
 * (такого предмета в архиве бренда нет) и `voluminous-eyelashes-trend-mix`,
 * `voluminous-eyelashes-butterfly-mix` (все кадры их лотков обрезаны по краю
 * или неотделимы от соседнего предмета). Разбор архива — в истории файла.
 */
export const LOCAL_PHOTOS: Record<string, string[]> = {
  'classic-curl-c-middle-11': [
    '/media/catalog/classic-curl-c-middle-11-1.jpg',
    '/media/catalog/classic-curl-c-middle-11-2.jpg',
  ],
  'classic-curl-c-inspiration-14': ['/media/catalog/classic-curl-c-inspiration-14-1.jpg'],
  'basic-curl-c-middle': ['/media/catalog/basic-curl-c-middle-1.jpg'],
  'basic-curl-c-inspiration-14': ['/media/catalog/basic-curl-c-inspiration-14-1.jpg'],
  'basic-curl-c-baby-8': ['/media/catalog/basic-curl-c-baby-8-1.jpg'],
  'needle-rays': ['/media/catalog/needle-rays-1.jpg'],
  'individual-eyelashes': ['/media/catalog/individual-eyelashes-1.jpg'],
  'reusable-mega-voluminous-flamboyance': [
    '/media/catalog/reusable-mega-voluminous-flamboyance-1.jpg',
    '/media/catalog/reusable-mega-voluminous-flamboyance-2.jpg',
  ],
  'mermaid-light': [
    '/media/catalog/mermaid-light-1.jpg',
    '/media/catalog/mermaid-light-2.jpg',
    '/media/catalog/mermaid-light-3.jpg',
  ],
  'modern-bride': ['/media/catalog/modern-bride-1.jpg'],
  'luxurious-bride': ['/media/catalog/luxurious-bride-1.jpg'],
  'morning-of-the-bride': ['/media/catalog/morning-of-the-bride-1.jpg'],
  'celebrity-look': ['/media/catalog/celebrity-look-1.jpg'],
  'caramel-glaze': ['/media/catalog/caramel-glaze-1.jpg'],
  'sun-glare': ['/media/catalog/sun-glare-1.jpg'],
  'lash-glue': ['/media/catalog/lash-glue-1.jpg', '/media/catalog/lash-glue-2.jpg'],
  'tweezers-curved': ['/media/catalog/tweezers-curved-1.jpg'],
}

/**
 * Коллекционные линейки — вторая ось навигации в шапке.
 *
 * Это ссылки на товары, а не данные о них: порядок и состав ряда выбрала
 * витрина (у этих линеек есть кадр закрытой коробки, у остальных — нет).
 * Список сверяется с живым каталогом: исчезла позиция в админке — пропала и
 * ссылка. Раньше ряд собирался по префиксу внутреннего id (`glass-…`), то
 * есть по данным, которых в API нет вовсе.
 */
export const COLLECTION_SLUGS = [
  'mermaid-light',
  'modern-bride',
  'luxurious-bride',
  'morning-of-the-bride',
  'celebrity-look',
  'caramel-glaze',
  'sun-glare',
]

export function bySlug(products: Product[], slug: string): Product | undefined {
  return products.find((p) => p.slug === slug)
}

/**
 * Товары по списку slug-ов витрины — в порядке списка, без тех, которых в
 * каталоге админки нет. Пустой результат — ряд или колонку не рисовать вовсе:
 * заголовок над пустым местом читается как поломка (аудит E-03).
 */
export function pickBySlugs(products: Product[], slugs: readonly string[]): Product[] {
  return slugs.flatMap((slug) => bySlug(products, slug) ?? [])
}

export function inStock(p: Product): boolean {
  return p.variants.some((v) => v.inStock)
}

/**
 * Строка заказа без пустых частей варианта.
 *
 * Название строки собирает админка: «<товар> — <название варианта>», а
 * варианты GLASS при переносе каталога заведены с меткой «микс 8–14 мм,
 * изгиб —» и «—, изгиб —» (import-glass-catalog). Витрина показывает такую
 * строку как «DUNE COCOA — микс 8–14 мм» и «Клей для пучков». В самой
 * админке и в её письмах строка остаётся прежней, пока не поправят названия
 * вариантов — это данные, а не витрина.
 */
export function lineName(name: string): string {
  const at = name.lastIndexOf(` ${UNSET} `)
  if (at < 0) return name
  const variant = name
    .slice(at + 3)
    .replace(/,\s*(?:изгиб|curl)\s+—\s*$/i, '')
    .replace(/^—\s*,\s*/, '')
    .trim()
  const product = name.slice(0, at)
  return isSet(variant) ? `${product} — ${variant}` : product
}

/**
 * Метка-заглушка первой вёрстки: «— ОПИСАНИЕ —», «— УТОЧНЯЕТСЯ —»,
 * «— TO BE CONFIRMED —», «— الوصف —». Каталог переехал в админку вместе с
 * ними (import-glass-catalog): «6 трендовых эффектов в одной палетке. —
 * ОПИСАНИЕ —», «Пинцет с прямыми кончиками. Сталь и размер: — УТОЧНЯЕТСЯ —».
 * Слово метки — прописными; в арабском письме прописных нет, поэтому две
 * арабские метки названы прямо.
 */
const BLANK_MARK = /—[ \u00a0]*(?:\p{Lu}[\p{Lu} \u00a0]*\p{Lu}|الوصف|قيد التأكيد)[ \u00a0]*—/u

/**
 * Текст товара без фраз с метками: фраза «Состав и объём: — УТОЧНЯЕТСЯ —»
 * уходит целиком, остальной текст бренда остаётся. Остался пустым — карточка
 * блок описания не рисует, а разметка для поисковиков — поле.
 */
export function dropBlanks(text: string): string {
  if (!BLANK_MARK.test(text)) return text
  return text
    .split('\n')
    .map((line) =>
      line
        .split(/(?<=[.!?…])\s+/)
        .filter((sentence) => !BLANK_MARK.test(sentence))
        .join(' '),
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * Микроразметка Product — требование брифа (SEO, п. 10.3). Оффер на каждый
 * артикул: наличие у вариантов разное, один общий оффер соврал бы.
 *
 * Пустого в разметке нет: описания нет — нет и поля (пустая строка или
 * метка вместо текста видна в выдаче), рубрики нет — нет и её, цены нет —
 * оффер без цены: price 0 поисковик прочитает как «бесплатно».
 */
export function productLd(
  product: Product,
  lang: Locale,
  { brand, category }: { brand: string; category: string | null },
) {
  const description = product.description[lang]
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name[lang],
    ...(description ? { description } : {}),
    image: product.images,
    ...(category ? { category } : {}),
    brand: { '@type': 'Brand', name: brand },
    offers: product.variants.map((v) => ({
      '@type': 'Offer',
      sku: v.sku,
      ...(product.price > 0 ? { price: product.price, priceCurrency: 'RUB' } : {}),
      availability: v.inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
    })),
  }
}
