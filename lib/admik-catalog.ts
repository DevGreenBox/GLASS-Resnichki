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
 * НЕПОЛНЫЙ СНИМОК (аудит E-05, пачка 9а+). Список пришёл, а карточка товара —
 * нет: товар не снят, мы его не дочитали. Его slug — в `unread`, и корзина с
 * избранным такую строку хранят как есть, а остальное чистят по прочитанному
 * (lib/catalog-snapshot). Список не прочитан (не ответил, ответил не списком,
 * пуст, обрезан) — `unread: null`, и не чистится ничего.
 *
 * ПОВТОР — по причине (`missOf`). Сразу, второй раз и с коротким ожиданием
 * (`MISS_TIMEOUT_MS`) — только быстрый сбой связи или 5xx, и пока он не
 * затянулся (`ReadLog`). Лимит ключа (429), отказ авторизации или запроса
 * (401/403/400) не повторяются: второй 429 в том же окне гарантирован и жжёт
 * ведро чтения, из которого живут расчёт, подсказки и статус заказа, а ключ
 * от повтора не починится. Таймаут тоже не повторяется: висящая админка
 * повиснет и второй раз; а если карточки одной пачки не ответили за время
 * ожидания, следующие пачки не запрашиваются вовсе (`readCards`) — худшее
 * ожидание страницы — список и одна пачка, а не 16 с на каждую.
 *
 * ПОСЛЕДНИЙ УДАЧНЫЙ ОТВЕТ (пачка 9а4). По каждому адресу память процесса
 * держит последний удачный ответ (`ReadLog`) и отдаёт его, когда админка не
 * ответила, адрес в окне отрицательного кэша или его уже проверяет другой
 * запрос — как Next отдаёт протухшую копию. В перерисовке ISR Next протухшую
 * запись перечитывает сам и при сбое её не отдаёт: без этой памяти один 502
 * админки в этот момент (или её перезапуск при выкатке) давал 15 с «не
 * загрузилось» в корзине и 502 в заказе у всех. «Не загрузилось» без запроса
 * — только адресу, у которого удачного ответа ещё не было.
 *
 * СРОК СТРАНИЦЫ. Неудачный ответ Next в кэш данных не кладёт, а срок ISR
 * страницы берёт по самому короткому `revalidate` среди её запросов. Повтор
 * идёт с обычным сроком: короткий срок ставят только страницы, которые
 * показывают дыру (`shortenForGaps`: главная, каталог, избранное, карточка
 * несчитанного товара; корзина и оформление — динамические), и сколько он —
 * решает причина (`pageTtl`: сбой — 15 с, висит — минута, лимит — не короче
 * минуты и `Retry-After`; сбой списка — и после 10 минут, `listPageTtl`).
 * Ответ 200 не того тела повторяется с коротким сроком кэша (`retryNow`), и
 * только он опускает срок всех страниц до 15 с: иначе мусорный 200 жил бы в
 * кэше данных пять минут.
 * Остальные страницы держат обычный срок: каталог у них только в подсказках
 * поиска и в провайдере, а одна сломанная карточка не должна держать весь сайт
 * на перерисовке раз в 15 с.
 *
 * ЗАПРОС ПОКУПАТЕЛЬНИЦЫ (пачка 9а8, Б-1, С-2). Кэш данных Next — только для
 * сборки и перерисовки ISR: там протухшую запись Next перечитывает сам, в фоне
 * для покупательницы. На запросе — динамические корзина, оформление, «заказ
 * принят», «Мои заказы» (каталог им приходит через макет) и ручки расчёта и
 * заказа — он отдавал протухшую запись и обновлял её без нашего таймаута,
 * каждым просмотром, и держал ответ до конца обновления: одна зависшая
 * карточка останавливала оформление у всех минут на пять, а обрыв соединения
 * админкой в этот момент обрывал сам ответ («failed to pipe response», пачка
 * 9а6 — тогда ручки читали из памяти, только пока копия молода). Теперь такие
 * запросы берут каталог из памяти процесса (`ReadLog`, lib/catalog-snapshot,
 * `readLive`): копия любого возраста — сразу, старше срока кэша — одно
 * обновление адреса в фоне своим запросом мимо кэша данных, со своим
 * таймаутом, склейкой и отрицательным кэшем; копии нет — обычное чтение.
 * Какой это рендер, решает `liveRender` (lib/render-mode); не видно — как
 * раньше, через кэш данных.
 */

import { cache } from 'react'
import { unstable_cache } from 'next/cache'
import { admik, type AdmikResult } from './admik'
import { LogGate, skippedNote } from './log-gate'
import { processState } from './process-state'
import { liveRender } from './render-mode'
import {
  Lanes,
  ReadLog,
  catalogTtl,
  goneWindow,
  listPageTtl,
  longerTtl,
  pageTtl,
  readOnRequest,
  readThrough,
  slugFate,
  snapshotState,
  type Miss,
} from './catalog-snapshot'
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

/** Сколько секунд витрина живёт на кэше каталога (lib/catalog-snapshot, `catalogTtl`). */
const TTL = catalogTtl(process.env.ADMIK_CATALOG_TTL)

/**
 * Повтор быстрого сбоя: ожидание короче общего (`TIMEOUT_MS` в lib/admik) —
 * карточка отвечает за миллисекунды, а после 5xx или сброшенного соединения
 * второй раз ждать двенадцать секунд незачем. `MISS_TTL` — срок страницы,
 * показывающей дыру после такого сбоя (lib/catalog-snapshot, `pageTtl`).
 */
const MISS_TTL = Math.min(TTL, 15)
const MISS_TIMEOUT_MS = 4_000

/**
 * Сколько помнится ответ «товара нет» (lib/catalog-snapshot, `goneWindow`, пачка
 * 9а8, С-3): минута, но не дольше срока кэша каталога — товар, вернувшийся в
 * продажу, витрина видит не позже, чем увидела бы новый.
 */
const GONE_TTL_MS = goneWindow(TTL)

/**
 * Удачные ответы, сбои подряд, идущие проверки и склейка запросов адресов
 * каталога — в памяти процесса (lib/catalog-snapshot, `ReadLog`, пачка 9а4).
 * Одна на процесс, а не на копию модуля (lib/process-state, пачка 9а7):
 * страницы и ручки расчёта и заказа Turbopack собирает в разные чанки, и с
 * переменной модуля у каждых была бы своя — страницы не прогревали бы память
 * ручек, а склейка работала бы только внутри копии.
 */
const reads = processState('catalog.reads', () => new ReadLog())

/**
 * Места фоновых обновлений — одни на процесс для каталога, реквизитов и
 * соответствий slug → uuid (lib/catalog-snapshot, `Lanes`, пачка 9а8 после
 * ревью): не больше 8 обновлений к админке одновременно.
 */
const lanes = processState('admik.refresh-lanes', () => new Lanes())

/**
 * «Не прочитан» и «не прочитаны» — одна строка вида в минуту, со счётчиком
 * (lib/log-gate, пачка 9а8, М-1): несчитанная карточка давала до тысячи
 * одинаковых строк за минуту, по строке на каждый сбор каталога.
 */
const quiet = processState('catalog.log-gate', () => new LogGate())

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
 * Сбой чтения и затянулся ли он (`ReadLog`). `cached` — сбой из отрицательного
 * кэша или идущей проверки: запроса в этот раз не было.
 */
type ReadMiss = Miss & { persistent: boolean; cached?: true }

/**
 * Запрос каталога под кэшем — через память процесса (lib/catalog-snapshot,
 * `readThrough`, пачка 9а4). Админка не ответила, адрес в окне отрицательного
 * кэша или его уже проверяет параллельный запрос — отдаётся последний удачный
 * ответ по этому адресу, как Next отдавал протухшую копию; удачного не было —
 * сбой (`missOf`). Быстрый сбой связи (`retryNow`) — ещё раз сразу, с коротким
 * ожиданием и тем же сроком кэша; ответ 200 не того тела — коротким сроком
 * (`MISS_TTL`); лимит, отказ, таймаут и затянувшийся сбой — без повтора (см.
 * шапку). `valid` — годится ли тело ответа 200.
 *
 * `live` — запрос покупательницы (пачка 9а8, шапка): память процесса и
 * обновление в фоне запросом мимо кэша данных (`readLive`). Копия моложе срока
 * кэша свежа так же, как запись кэша данных (пачка 9а6); старше — копия.
 * Раньше так читали только ручки расчёта и заказа, и только пока копия
 * молода; дальше и они шли в кэш данных и висели вместе со страницами.
 */
async function read<T>(
  path: string,
  valid?: (data: unknown) => boolean,
  list = false,
  live = false,
): Promise<{ res: AdmikResult<T>; miss: ReadMiss | null; copy?: { miss?: ReadMiss } }> {
  // Старше срока кэша и минуты запаса — протухшая запись кэша данных:
  // копия, а не свежее чтение (пачка 9а6). «Товара нет» помнится окно (9а8).
  const opts = { valid, list, staleMs: (TTL + 60) * 1000, goneMs: GONE_TTL_MS }
  // Без `revalidate` — `cache: 'no-store'`: мимо кэша данных, с нашим таймаутом.
  const direct = (retry: null | 'same' | 'short') => admik<T>(path, retry === null ? {} : { timeoutMs: MISS_TIMEOUT_MS })
  const got = !live
    ? await readThrough(
        reads,
        path,
        (retry) =>
          retry === null
            ? admik<T>(path, { revalidate: TTL, tags: [TAG] })
            : admik<T>(path, { revalidate: retry === 'short' ? MISS_TTL : TTL, tags: [TAG], timeoutMs: MISS_TIMEOUT_MS }),
        opts,
      )
    : // Запрос покупательницы — память процесса; при сроке кэша 0 — каждое чтение к админке (`readOnRequest`).
      await readOnRequest(reads, path, direct, { ...opts, youngMs: TTL * 1000, lanes })
  if (got.kind === 'young') return { res: { ok: true, status: 200, data: got.data as T }, miss: null }
  if (got.kind === 'fresh') return { res: got.res, miss: null }
  // Копия из памяти: показать можно, а судить по ней о составе каталога — нет
  // (`copy`, пачка 9а5); `copy.miss` — почему не спросили или не дождались.
  if (got.kind === 'good') {
    return { res: { ok: true, status: 200, data: got.data as T }, miss: null, copy: got.miss ? { miss: got.miss } : {} }
  }
  return { res: got.res ?? { ok: false, status: 502, code: 'upstream' }, miss: got.miss }
}

/**
 * Список slug-ов в том порядке, в котором их отдаёт админка. `truncated` —
 * товаров больше `CATALOG_MAX`, и хвоста витрина не видела. Страница списка —
 * только массив: ответ 200 без него — сбой, а не «товаров нет» (иначе такой
 * ответ вычистил бы все корзины).
 */
async function listSlugs(lang: Locale, live = false): Promise<{
  slugs: string[]
  ok: boolean
  truncated: boolean
  /** Все страницы — ответы админки, а не копия из памяти (пачка 9а5, `snapshotState`). */
  fresh: boolean
  miss: ReadMiss | null
}> {
  const slugs: string[] = []
  let fresh = true
  // Страница списка из копии — почему: по этой причине срок страниц короче.
  let copyMiss: ReadMiss | null = null
  for (let offset = 0; offset < CATALOG_MAX; offset += PAGE) {
    const { res, miss, copy } = await read<AdmikListItem[]>(
      `/products?limit=${PAGE}&offset=${offset}&lang=${lang}`,
      Array.isArray,
      true,
      live,
    )
    if (miss || !res.ok || !Array.isArray(res.data)) {
      return { slugs, ok: false, truncated: false, fresh, miss: miss ?? { kind: 'refused', persistent: false } }
    }
    if (copy) {
      fresh = false
      copyMiss = copy.miss ?? copyMiss
    }
    for (const row of res.data) {
      const slug = text(row?.slug)
      if (slug) slugs.push(slug)
    }
    if (res.data.length < PAGE) return { slugs, ok: true, truncated: false, fresh, miss: copyMiss }
  }
  console.warn(
    `[admik-catalog] в админке больше ${CATALOG_MAX} товаров — витрина показывает первые ${CATALOG_MAX}`,
  )
  return { slugs, ok: true, truncated: true, fresh, miss: copyMiss }
}

/**
 * Карточки пачками по `CONCURRENCY`: лавина из сотни запросов админке не
 * нужна. Большая часть пачки не ответила за время ожидания — админка висит, и
 * следующие пачки не запрашиваются: их slug-и сразу несчитанные. Иначе
 * страница ждала бы по 12 с на каждую пачку.
 */
async function readCards(
  slugs: string[],
  lang: Locale,
  live = false,
): Promise<{ reads: (AdmikResult<AdmikDetail> | null)[]; misses: ReadMiss[] }> {
  const reads: (AdmikResult<AdmikDetail> | null)[] = []
  const found: ReadMiss[] = []
  for (let i = 0; i < slugs.length; i += CONCURRENCY) {
    const batch = await Promise.all(
      slugs
        .slice(i, i + CONCURRENCY)
        .map((slug) => read<AdmikDetail>(`/products/${encodeURIComponent(slug)}?lang=${lang}`, undefined, false, live)),
    )
    for (const { res, miss } of batch) {
      reads.push(miss ? null : res)
      if (miss) found.push(miss)
    }
    // Админка висит — большая часть пачки не ответила за время ожидания (сбои
    // из отрицательного кэша не в счёт: запроса не было). Одна зависшая
    // карточка — не повод не читать остальные.
    const hung = batch.filter((r) => r.miss?.kind === 'timeout' && !r.miss.cached).length
    if (hung * 2 > batch.length) {
      while (reads.length < slugs.length) reads.push(null)
      break
    }
  }
  return { reads, misses: found }
}

export type CatalogSnapshot = {
  products: Product[]
  /**
   * Знаем ли мы состав каталога. `false` — админка не ответила, и список
   * пустой не потому, что товара нет, а потому что мы его не видели.
   */
  ok: boolean
  /**
   * Slug-и несчитанных карточек; `null` — не прочитан сам список
   * (lib/catalog-snapshot, аудит E-05). Судить «товара больше нет» —
   * выбросить строку корзины, отдать 404 карточки, назвать позицию снятой —
   * можно только о товаре не из этого списка (`slugFate`).
   */
  unread: string[] | null
  /** Список и все карточки прочитаны. */
  complete: boolean
  /**
   * Срок ISR страницы, показывающей дыру в каталоге, в секундах; `null` —
   * обычный (`pageTtl`). Ставит его `shortenForGaps`.
   */
  ttl: number | null
  /**
   * Срок кэша списка товаров, в секундах (пачка 9а5, С-1): у каждого языка он
   * свой, и список одного языка может ещё не знать новинку, уже видную на
   * другом. Строку корзины и отметку моложе этого срока браузер не чистит
   * (lib/store-sync, `young`).
   */
  listTtl: number
}

const LIMITS = { short: MISS_TTL, ttl: TTL }

/**
 * Страница показывает каталог — сетку, карточку, избранное: дыра в
 * снимке укорачивает её срок ISR до `snapshot.ttl`. Без запроса в админку:
 * `unstable_cache` с числовым `revalidate` снижает срок страницы так же, как
 * `fetch` с коротким `revalidate` (Next 16, кэш без cache components), а
 * функция внутри только возвращает число. Вне ISR (динамические страницы,
 * ручки) срок ни на что не влияет.
 *
 * `slug` — карточка товара: короче только у карточки несчитанного товара,
 * остальные карточки дырой в каталоге не задеты.
 */
/** Дольше этого «Обновить» не ждёт (пачка 9а5): пять минут на кнопке — не честность, а тупик. */
const RETRY_WAIT_MAX = 60

/**
 * Через сколько секунд от отрисовки «Обновить» сработает — для честного
 * «Обновить можно через N с» (components/site/ReloadButton, пачка 9а4): срок,
 * что ставит дыра в каталоге (`ttl`), иначе обычный — но не больше минуты.
 * Относительный срок, а не время по часам сервера (пачка 9а5): часы браузера
 * с ними расходятся.
 */
export function pageRetryIn(snapshot: CatalogSnapshot): number {
  return Math.min(RETRY_WAIT_MAX, snapshot.ttl ?? TTL)
}

/**
 * Срок «Обновить» и когда отрисована эта копия страницы (пачка 9а6): отсчёт
 * идёт от отрисовки, и у протухшей копии кнопка активна сразу.
 */
export function pageRetry(snapshot: CatalogSnapshot): { retryIn: number; renderedAt: number } {
  return { retryIn: pageRetryIn(snapshot), renderedAt: Date.now() }
}

/** Предупреждение «не видно, ISR это или запрос» уже было — одно на процесс. */
const blind = processState('catalog.render-blind', () => ({ warned: false }))

/**
 * Страница или макет рисуется на запрос покупательницы (lib/render-mode,
 * пачка 9а8)? Не видно — как раньше, через кэш данных, и один раз в журнал:
 * значит, Next обновили и хука хранилища больше нет — Б-1 вернулся.
 */
function liveMode(): boolean {
  const live = liveRender()
  if (live === null && !blind.warned) {
    blind.warned = true
    console.warn(
      '[admik-catalog] не видно, перерисовка ISR это или запрос покупательницы (нет fetch.__nextGetStaticStore) — каталог страниц читается через кэш данных Next, как до пачки 9а8',
    )
  }
  return live === true
}

export async function shortenForGaps(snapshot: CatalogSnapshot, slug?: string): Promise<void> {
  const ttl = snapshot.ttl
  if (!ttl) return
  if (slug !== undefined && slugFate(snapshot, slug) !== 'unread') return
  if (slug === undefined && snapshot.complete) return
  await unstable_cache(async () => ttl, ['glass-catalog-gap', String(ttl)], { revalidate: ttl })()
}

/**
 * Каталог витрины на выбранном языке.
 *
 * `cache` из React: страница зовёт функцию из нескольких мест (сетка,
 * заголовок со счётчиком, коллекции), а каталог собирается один раз на запрос.
 *
 * `from` — `route` у ручек расчёта и заказа: всегда запрос покупательницы.
 * `page` — страницы и макет: запрос это или перерисовка ISR, решает
 * `liveMode` (пачка 9а8). `params` — `generateStaticParams` на сборке: всегда
 * через кэш данных (ревью 9а8, мелочь 6). Next считает её «не пререндером»
 * (`supportsDynamicResponse`), и она читала весь каталог лишним кругом мимо
 * кэша данных: записей для страниц, собираемых следом, этот круг не оставлял.
 */
export const getCatalog = cache(async (lang: Locale, from: 'page' | 'route' | 'params' = 'page'): Promise<CatalogSnapshot> => {
  // Запрос покупательницы — из памяти процесса, перерисовка ISR — через кэш данных (см. `read`).
  const live = from === 'route' || (from === 'page' && liveMode())
  const list = await listSlugs(lang, live)
  if (!list.ok && list.slugs.length === 0) {
    // Сбой списка «затянувшимся» срок не отменяет (`listPageTtl`).
    const ttl = list.miss ? listPageTtl(list.miss, LIMITS) : null
    const gate = quiet.pass(`list ${lang} ${list.miss?.kind ?? '—'}`)
    if (gate) {
      console.error(
        `[admik-catalog] ${lang}: список товаров не прочитан (${list.miss?.kind ?? '—'}${list.miss?.persistent ? ', давно' : ''}) — каталог недоступен, корзины не чистятся${ttl ? `, страницы с каталогом перечитаются через ${ttl} с` : ''}${skippedNote(gate, quiet.windowMs)}`,
      )
    }
    return { products: [], ok: false, unread: null, complete: false, ttl, listTtl: TTL }
  }

  const cards = await readCards(list.slugs, lang, live)

  /* Не прочитанная карточка (`unread`) и карточка, из которой товара не
     выходит (404, нет slug или названия), — разное: первая — дыра в знании,
     вторая — снятый товар (lib/catalog-snapshot). */
  const rows: { product: Product; featured: boolean }[] = []
  const unread: string[] = []
  list.slugs.forEach((slug, i) => {
    const res = cards.reads[i]
    if (!res) {
      unread.push(slug)
      return
    }
    const row = res.ok && res.data ? toProduct(res.data) : null
    if (row) rows.push(row)
  })
  const ttl = longerTtl(pageTtl(cards.misses, LIMITS), list.miss ? listPageTtl(list.miss, LIMITS) : null)
  const gate = unread.length > 0 ? quiet.pass(`cards ${lang}`) : null
  if (gate) {
    const why = [...new Set(cards.misses.map((m) => m.kind + (m.persistent ? ', давно' : '')))].join('; ') || 'timeout'
    console.error(
      `[admik-catalog] ${lang}: ${unread.length} из ${list.slugs.length} карточек не прочитаны (${why}) — эти позиции в корзинах сохраняются${ttl ? `, страницы с каталогом перечитаются через ${ttl} с` : ''}${skippedNote(gate, quiet.windowMs)}`,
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
    // Список из копии — показываем, но не чистим корзины, не отдаём 404 и не
    // говорим «снято» (пачка 9а5): в копии может не быть новинки.
    listFresh: list.fresh,
    truncated: list.truncated,
    listed: list.slugs.length,
    products: ordered.length,
    unread,
  })
  return { products: ordered, ...state, ttl, listTtl: TTL }
})
