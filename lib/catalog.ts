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
 *   4. РАНТАЙМ-КАТАЛОГ (`PRODUCTS`) — совместимость для браузера, см. ниже.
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
  /** Длина в миллиметрах или «микс». «—» — в админке не указана. */
  length: string
  /** Изгиб: C, D, CC. «—» — в админке не указан. */
  curl: string
  inStock: boolean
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

/* ─── Рантайм-каталог для браузера ─────────────────────────────────────────

   Каталог приезжает с сервера пропсами в `components/CatalogProvider.tsx`, и
   клиентские блоки читают его хуком `useCatalog()`. Этот массив — второй путь
   к тем же данным, ровно для одного случая: `components/site/CheckoutView.tsx`
   править по условиям задачи нельзя, а он читает каталог импортом `PRODUCTS`.
   Провайдер наполняет массив до отрисовки детей, поэтому импорт продолжает
   работать как раньше — и на сервере при SSR, и в браузере.

   Содержимое одно на всю витрину и не зависит от посетителя, поэтому запись
   из разных запросов не мешает друг другу. В новом коде пользоваться
   `useCatalog()`: массив — совместимость, а не интерфейс. */
export const PRODUCTS: Product[] = []

/** Наполняет рантайм-каталог. Зовёт только `CatalogProvider`. */
export function setRuntimeCatalog(products: Product[]): void {
  PRODUCTS.splice(0, PRODUCTS.length, ...products)
}

export function bySlug(products: Product[], slug: string): Product | undefined {
  return products.find((p) => p.slug === slug)
}

export function inStock(p: Product): boolean {
  return p.variants.some((v) => v.inStock)
}
