/**
 * Каталог витрины из админки Admik.
 *
 * Читает Storefront API (`GET /products`, `GET /products/:slug`) и приводит
 * ответ к типам витрины (`lib/catalog.ts`). Серверный модуль: ключ и адрес
 * админки живут в `lib/admik.ts`, в браузер не уезжают, браузер получает уже
 * готовый каталог пропсами от серверных страниц.
 *
 * ПОЧЕМУ ВЕСЬ КАТАЛОГ ЦЕЛИКОМ. Витрина фильтрует, сортирует и ищет в браузере:
 * панель фильтра, подбор по длине, поиск в шапке, корзина и избранное работают
 * по полному списку без обращений к серверу. Поэтому страница один раз берёт
 * весь каталог, а не страницу выдачи. Потолок — `CATALOG_MAX`; выше него
 * витрине нужна серверная пагинация, и это отдельная работа, а не параметр.
 *
 * ПОЧЕМУ КАРТОЧКА НА КАЖДЫЙ ТОВАР. В списке API нет ни вариантов, ни описания:
 * `GET /products` отдаёт имя, цену, флаги и одно изображение. Витрине нужны
 * артикулы вариантов (быстрое добавление в корзину с плитки, фильтр по длине и
 * изгибу, строки корзины) и описание. Поэтому список даёт состав и порядок, а
 * подробности берутся карточкой на товар — параллельно, пачками по
 * `CONCURRENCY`, и всё это под кэшем.
 *
 * КЭШ. Каждый запрос помечен `revalidate` (по умолчанию 5 минут,
 * `ADMIK_CATALOG_TTL`) и меткой `catalog`. Поэтому клики по фильтрам, переходы
 * между страницами и повторные заходы не стоят ни одного обращения к админке,
 * а правка товара доезжает до витрины сама — за время жизни кэша. Внутри
 * одного запроса страница собирает каталог один раз: `cache` из React.
 *
 * ЯЗЫК. Админка переводит имя и описание по `?lang=`. Запрос идёт на язык
 * витрины, которую открыли; перевода нет — админка сама отдаёт базовый
 * (русский) текст, и это честнее пустой карточки.
 *
 * ПАДЕНИЕ АДМИНКИ. Исключений наружу нет: снимок возвращает `ok: false` и
 * пустой список, а страницы показывают словами, что каталог сейчас недоступен.
 * Пустая сетка без объяснения читается как «товар кончился» — это неправда.
 *
 * НЕПОЛНЫЙ СНИМОК (аудит E-05). Список пришёл, а карточка товара — нет
 * (таймаут, перезапуск админки, 502): товар не снят, мы его просто не
 * дочитали. Такой снимок помечен `complete: false`, и корзина с избранным по
 * нему не чистятся (lib/catalog-snapshot). Не прочитанное читается второй раз
 * — сразу, с коротким сроком (`MISS_TTL`) и ожиданием (`MISS_TIMEOUT_MS`).
 * Короткий срок здесь не ради кэша данных — неудачный ответ Next в него не
 * кладёт, — а ради страниц: Next берёт срок страницы по самому короткому
 * `revalidate` среди её запросов, и страница с дырой в каталоге живёт в кэше
 * ISR секунды, а не пять минут. Так же — с неотвеченным списком.
 */

import { cache } from 'react'
import { admik, type AdmikResult } from './admik'
import { cardMissed, snapshotState } from './catalog-snapshot'
import {
  CATEGORIES,
  LOCAL_PHOTOS,
  UNSET,
  dropBlanks,
  type Badge,
  type Category,
  type Product,
  type Variant,
} from './catalog'
import { LOCALES, type Locale } from './i18n'

if (typeof window !== 'undefined') {
  throw new Error('lib/admik-catalog: серверный модуль не должен попадать в браузер')
}

/** Сколько секунд витрина живёт на кэше каталога. */
const TTL = (() => {
  const raw = Number(process.env.ADMIK_CATALOG_TTL)
  return Number.isFinite(raw) && raw >= 0 ? Math.trunc(raw) : 300
})()

/**
 * Повтор того, что не прочиталось: срок в секундах — он же потолок срока
 * страницы, на которой каталог вышел неполным, — и ожидание. Ожидание короче
 * общего (`TIMEOUT_MS` в lib/admik): карточка отвечает за миллисекунды, а
 * второй раз ждать двенадцать секунд значило бы держать страницу вдвое дольше
 * ровно тогда, когда админке и так плохо.
 */
const MISS_TTL = Math.min(TTL, 15)
const MISS_TIMEOUT_MS = 4_000

/** Метка кэша: одна на все запросы каталога. */
const TAG = 'catalog'

/** Размер страницы списка — потолок админки (`limit` 1…100). */
const PAGE = 100

/** Потолок каталога, который витрина умеет держать в браузере. */
const CATALOG_MAX = 200

/** Сколько карточек тянем одновременно, чтобы не устроить админке лавину. */
const CONCURRENCY = 8

/* ─── Ответы админки (только те поля, которые читает витрина) ───────────── */

type AdmikListItem = { slug?: unknown }

type AdmikVariant = {
  sku?: unknown
  name?: unknown
  attributes?: unknown
  inStock?: unknown
}

type AdmikMedia = { url?: unknown; type?: unknown; isPrimary?: unknown }

type AdmikDetail = {
  slug?: unknown
  sku?: unknown
  name?: unknown
  description?: unknown
  price?: unknown
  compareAtPrice?: unknown
  discountPct?: unknown
  isNew?: unknown
  isFeatured?: unknown
  categories?: unknown
  attributes?: unknown
  variants?: unknown
  media?: unknown
  inStock?: unknown
}

/* ─── Разбор значений ───────────────────────────────────────────────────── */

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** Цены админка отдаёт строками NUMERIC («590.00»), чтобы не терять копейки. */
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(text(v))
  return Number.isFinite(n) ? n : 0
}

/**
 * Один текст на все три языка.
 *
 * Тип `Product` несёт переводы словарём: его читают двадцать компонентов, и у
 * каждого на руках язык своей страницы. Но страница рендерится под один язык,
 * и запрос в админку уже сделан на нём — поэтому все ключи несут один и тот же
 * перевод. Так витрина не тянет три каталога туда, где нужен один.
 */
function localized(v: string): Record<Locale, string> {
  return Object.fromEntries(LOCALES.map((l) => [l, v])) as Record<Locale, string>
}

/**
 * Значение атрибута по одному из кодов, регистр и пробелы не важны.
 *
 * Коды латиницей — канон платформы (docs/14 §3), русские дубли админка тоже
 * допускает, поэтому ищем и те и другие.
 */
function attr(raw: unknown, keys: string[]): string {
  if (typeof raw !== 'object' || raw === null) return ''
  const bag = raw as Record<string, unknown>
  const want = keys.map((k) => k.toLowerCase())
  for (const [key, value] of Object.entries(bag)) {
    if (!want.includes(key.trim().toLowerCase())) continue
    if (typeof value === 'string' || typeof value === 'number') return String(value).trim()
  }
  return ''
}

const LENGTH_KEYS = ['length', 'длина', 'длина, мм', 'size', 'размер']
const CURL_KEYS = ['curl', 'изгиб', 'bend']
const SUMMARY_KEYS = ['summary', 'краткое описание', 'подзаголовок', 'tagline', 'short']

/**
 * Длина и изгиб варианта.
 *
 * Канон — атрибуты варианта с кодами `length` и `curl`: заполнены в админке —
 * берём их, и ничего угадывать не нужно. Пока их нет, единственное место, где
 * эти два числа живут, — метка варианта: админка требует писать её в поле
 * «Название» (docs/14 §4), и в каталоге GLASS она выглядит как «11 мм, изгиб C»
 * или «микс 8–13 мм, изгиб C». Разбираем именно эту форму и ничего больше: не
 * разобралось — вся метка считается длиной, изгиб остаётся неизвестным.
 *
 * `UNSET` («—») значит «не указано»: фильтр такие значения не предлагает,
 * подписи и характеристики их не печатают (`isSet`, `variantLabel`), а
 * карточка товара не показывает выбор варианта. Выдумывать изгиб по типу
 * товара нельзя.
 */
function variantSpec(v: AdmikVariant): { length: string; curl: string } {
  const fromAttrs = {
    length: attr(v.attributes, LENGTH_KEYS),
    curl: attr(v.attributes, CURL_KEYS),
  }
  if (fromAttrs.length || fromAttrs.curl) {
    return { length: fromAttrs.length || UNSET, curl: fromAttrs.curl || UNSET }
  }

  const label = text(v.name)
  if (!label) return { length: UNSET, curl: UNSET }

  const m = /^(.*?),\s*(?:изгиб|curl)\s+(.+)$/i.exec(label)
  if (m) return { length: m[1].trim() || UNSET, curl: m[2].trim() || UNSET }
  return { length: label, curl: UNSET }
}

/**
 * Строка под названием («База под длинные пучки») и само описание.
 *
 * В модели админки краткого описания нет: есть название и описание. Поэтому
 * сначала ищем атрибут товара `summary` — заполнят его, и витрина перестанет
 * что-либо выводить сама. Пока его нет, берём первую фразу описания: каталог
 * загружен в админку склейкой «краткое. подробное», и первая фраза — ровно та
 * строка, которая и была краткой.
 *
 * Условия, чтобы не разрезать пополам обычный текст: фраза не короче 11 и не
 * длиннее 90 знаков, перед точкой не цифра и не пробел (иначе «1.5 г клея»
 * превратилось бы в «1»), после точки пробел и непустой остаток.
 *
 * Ничего не нашлось — строка пустая, и карточка просто её не рисует.
 * Придумывать за бренд одно слово так же нельзя, как и всё описание.
 */
function splitText(description: string, summaryAttr: string): { summary: string; description: string } {
  if (summaryAttr) return { summary: summaryAttr, description }

  const m = /^(.{9,88}?[^\d\s][.!?])\s+(\S[\s\S]*)$/.exec(description)
  if (!m) return { summary: '', description }
  // Точку в конце краткой строки не оставляем: это подпись, а не фраза.
  return { summary: m[1].replace(/\.$/, ''), description: m[2] }
}

/**
 * Рубрика витрины по категориям товара.
 *
 * Товар может лежать в нескольких категориях админки; берём первую, которую
 * витрина знает, в порядке самих рубрик — чтобы «ресницы» не проиграли
 * случайной служебной категории. Ни одной знакомой — `null`.
 */
function pickCategory(raw: unknown): Category | null {
  const slugs = Array.isArray(raw) ? raw.map(text).filter(Boolean) : []
  return CATEGORIES.find((c) => slugs.includes(c)) ?? null
}

/**
 * Кадры товара: сначала медиа из админки, потом локальная съёмка бренда.
 *
 * Главное фото (`isPrimary`) идёт первым — на нём стоит карточка в сетке.
 * Видео и документы пропускаем: галерея витрины показывает только фотографии.
 */
function pickImages(raw: unknown, slug: string): string[] {
  const media = Array.isArray(raw) ? (raw as AdmikMedia[]) : []
  const photos = media
    .filter((m) => text(m.url) && (text(m.type) === 'image' || text(m.type) === ''))
    .sort((a, b) => Number(b.isPrimary === true) - Number(a.isPrimary === true))
    .map((m) => text(m.url))

  if (photos.length) return photos
  return LOCAL_PHOTOS[slug] ?? []
}

/**
 * Варианты товара.
 *
 * У товара без вариантов витрине всё равно нужен один: с плитки кладут в
 * корзину по артикулу. Берём артикул самого товара — заказ такой позиции
 * собирается по id товара, это умеет `resolveItems`.
 */
function pickVariants(detail: AdmikDetail, slug: string): Variant[] {
  const raw = Array.isArray(detail.variants) ? (detail.variants as AdmikVariant[]) : []
  const variants = raw
    .filter((v) => text(v.sku))
    .map((v) => ({ sku: text(v.sku), ...variantSpec(v), inStock: v.inStock === true }))

  if (variants.length) return variants
  return [{ sku: text(detail.sku) || slug, length: UNSET, curl: UNSET, inStock: detail.inStock === true }]
}

/**
 * Карточка админки → товар витрины.
 *
 * `rank` проставляется позже, по месту в упорядоченном списке, а `featured`
 * нужен только для этого порядка и в сам товар не попадает.
 */
function toProduct(detail: AdmikDetail): { product: Product; featured: boolean } | null {
  const slug = text(detail.slug)
  const name = text(detail.name)
  if (!slug || !name) return null

  const price = num(detail.price)
  const oldPrice = num(detail.compareAtPrice)
  const discount = Number(detail.discountPct)
  const isNew = detail.isNew === true
  const featured = detail.isFeatured === true
  const badge: Badge | undefined = isNew ? 'new' : featured ? 'hit' : undefined
  const texts = splitText(text(detail.description), attr(detail.attributes, SUMMARY_KEYS))
  /* Цены нет: в админке у нового товара 0 по умолчанию. Такой товар витрина
     не продаёт — он виден, но «нет в наличии», и цены на нём нет: ни «0 ₽»,
     ни рамки «— ЦЕНА —». Оформить его значило бы отдать товар даром — цену
     заказа админка считает по тому же нулю. */
  const variants = pickVariants(detail, slug)
  const forSale = price > 0 ? variants : variants.map((v) => ({ ...v, inStock: false }))

  return {
    featured,
    product: {
      id: slug,
      slug,
      name: localized(name),
      // Без фраз с рамками первой вёрстки («— ОПИСАНИЕ —», «— УТОЧНЯЕТСЯ —»):
      // их перенесли в админку вместе с каталогом (`dropBlanks`).
      summary: localized(dropBlanks(texts.summary)),
      description: localized(dropBlanks(texts.description)),
      category: pickCategory(detail.categories),
      price,
      // Зачёркнутая цена показывается, только когда она действительно выше:
      // «старая цена» ниже нынешней — это не скидка, а ошибка в данных.
      ...(oldPrice > price ? { oldPrice } : {}),
      ...(Number.isFinite(discount) && discount > 0 ? { discount: Math.trunc(discount) } : {}),
      ...(badge ? { badge } : {}),
      images: pickImages(detail.media, slug),
      variants: forSale,
      rank: 0,
    },
  }
}

/* ─── Запросы ──────────────────────────────────────────────────────────── */

/**
 * Запрос каталога под кэшем. Не прочитался (`cardMissed`: сбой, а не 404) —
 * ещё раз, коротким сроком и ожиданием (`MISS_TTL`, см. шапку файла).
 */
async function read<T>(path: string): Promise<AdmikResult<T>> {
  const res = await admik<T>(path, { revalidate: TTL, tags: [TAG] })
  if (!cardMissed(res)) return res
  return admik<T>(path, { revalidate: MISS_TTL, tags: [TAG], timeoutMs: MISS_TIMEOUT_MS })
}

/**
 * Список slug-ов в том порядке, в котором их отдаёт админка. `truncated` —
 * товаров больше `CATALOG_MAX`, и хвоста витрина не видела.
 */
async function listSlugs(lang: Locale): Promise<{ slugs: string[]; ok: boolean; truncated: boolean }> {
  const slugs: string[] = []
  for (let offset = 0; offset < CATALOG_MAX; offset += PAGE) {
    const res = await read<AdmikListItem[]>(`/products?limit=${PAGE}&offset=${offset}&lang=${lang}`)
    if (!res.ok) return { slugs, ok: false, truncated: false }

    const page = Array.isArray(res.data) ? res.data : []
    for (const row of page) {
      const slug = text(row.slug)
      if (slug) slugs.push(slug)
    }
    if (page.length < PAGE) return { slugs, ok: true, truncated: false }
  }
  console.warn(
    `[admik-catalog] в админке больше ${CATALOG_MAX} товаров — витрина показывает первые ${CATALOG_MAX}`,
  )
  return { slugs, ok: true, truncated: true }
}

/** Пачками по `CONCURRENCY`: лавина из сотни запросов админке не нужна. */
async function inBatches<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = []
  for (let i = 0; i < items.length; i += CONCURRENCY) {
    out.push(...(await Promise.all(items.slice(i, i + CONCURRENCY).map(fn))))
  }
  return out
}

export type CatalogSnapshot = {
  products: Product[]
  /**
   * Знаем ли мы состав каталога. `false` — админка не ответила, и список
   * пустой не потому, что товара нет, а потому что мы его не видели.
   */
  ok: boolean
  /**
   * Снимок полный: ни одна карточка не пропала из-за сбоя (lib/catalog-snapshot,
   * аудит E-05). Только по полному снимку можно сказать «товара больше нет» —
   * выбросить строку корзины, отдать 404 карточки, назвать позицию снятой.
   */
  complete: boolean
}

/**
 * Каталог витрины на выбранном языке.
 *
 * `cache` из React: страница зовёт функцию из нескольких мест (сетка,
 * заголовок со счётчиком, коллекции), а каталог собирается один раз на запрос.
 */
export const getCatalog = cache(async (lang: Locale): Promise<CatalogSnapshot> => {
  const list = await listSlugs(lang)
  if (!list.ok && list.slugs.length === 0) return { products: [], ok: false, complete: false }

  const details = await inBatches(list.slugs, (slug) =>
    read<AdmikDetail>(`/products/${encodeURIComponent(slug)}?lang=${lang}`),
  )

  /* Не прочитанная карточка (`missed`) и карточка, из которой товара не
     выходит (404, нет slug или названия), — разное: первая делает снимок
     неполным, вторая — нет (lib/catalog-snapshot). */
  const rows: { product: Product; featured: boolean }[] = []
  let missed = 0
  for (const res of details) {
    if (cardMissed(res)) {
      missed += 1
      continue
    }
    const row = res.ok && res.data ? toProduct(res.data) : null
    if (row) rows.push(row)
  }
  if (missed > 0) {
    console.error(
      `[admik-catalog] ${lang}: ${missed} из ${list.slugs.length} карточек не прочитаны и после повтора — снимок неполный: корзины по нему не чистятся, страница перечитается через ${MISS_TTL} с`,
    )
  }

  /* «Популярные» — сначала хиты админки, дальше её собственный порядок
     (новые сверху). Своего рейтинга у витрины больше нет: он был выдуман
     руками, а флаг «Рекомендуемый/Хит» ставит владелец магазина.
     Сортировка в V8 устойчивая, поэтому порядок внутри групп сохраняется. */
  const ordered = rows
    .sort((a, b) => Number(b.featured) - Number(a.featured))
    .map((row, i) => ({ ...row.product, rank: i }))

  // Список прочитан, но ни одной карточки — для витрины это та же беда связи,
  // что и неотвеченный список: сказать «ничего не нашлось» было бы неправдой.
  const state = snapshotState({
    listOk: list.ok,
    truncated: list.truncated,
    listed: list.slugs.length,
    products: ordered.length,
    missed,
  })
  return { products: ordered, ...state }
})
