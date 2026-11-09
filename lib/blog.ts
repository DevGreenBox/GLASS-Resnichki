/**
 * Записи блога: откуда берутся.
 *
 * Источник один — Storefront API админки Admik (`ADMIK_BLOG_URL`): туда клиент
 * складывает записи вместе с товарами, в одном рабочем месте. Витрина ничего
 * у себя не хранит.
 *
 * Админка не ответила — лента пустая, и страница пишет «Пока пусто» (аудит
 * E-14). Раньше на сбой (в том числе на холодном кэше после 2,5 с ожидания)
 * лента молча бралась из файла `blog.json` прежней встроенной админки витрины
 * (удалена 04.11.2026, E-15), а без файла — из трёх записей-заготовок с
 * рамками «— ЗАГОЛОВОК ЗАПИСИ —»: покупатель видел либо старые записи, которые
 * править некому, либо рамки. Прогретая лента от сбоя не пустеет: последний
 * удачный ответ хранится в памяти процесса и показывается, пока админка не
 * ответит снова (не дольше шести часов).
 *
 * ПАМЯТЬ ПРОЦЕССА (пачка 9а8 после ревью). Страница «Событий» динамическая,
 * и через кэш данных Next каждый её просмотр при протухшей записи запускал
 * своё фоновое обновление ленты — без нашего таймаута (Next не передаёт
 * `signal`, обновляя протухшую запись), до `headersTimeout` undici, 300 с:
 * при висящей админке каждый просмотр (и бот, обходящий блог) оставлял к ней
 * повисший запрос. Теперь лента читается как каталог на запросе покупательницы
 * (lib/catalog-snapshot, `readOnRequest`): копия моложе срока — без запроса,
 * старше — сразу, а обновляется одним запросом в фоне мимо кэша данных, со
 * своим таймаутом и общими местами фоновых обновлений (`Lanes`); копии нет —
 * обычное чтение, склеенное для одновременных просмотров; сбой — окно
 * отрицательного кэша (15 с), без запроса. Перерисовка ISR (если страница ею
 * станет) и «не видно, какой это рендер» читают через кэш данных, как раньше.
 *
 * Все границы данных здесь обрезаны по длине и количеству. Записи приходят
 * из внешней системы: без ограничений один пост на сто тысяч символов съедает
 * память на каждый запрос страницы.
 */

import type { Localized } from '@/lib/events'
import { Lanes, ReadLog, catalogTtl, readOnRequest, readThrough, type ReadResult } from './catalog-snapshot.ts'
import { withDeadline } from './deadline.ts'
import { LOCALES, type Locale } from './i18n.ts'
import { LogGate, skippedNote } from './log-gate.ts'
import { processState } from './process-state.ts'
import { liveRender } from './render-mode.ts'

export type { Localized }

export type BlogPhoto = {
  src: string
  /** Куда ведёт кадр. Чаще всего карточка товара, о котором запись. */
  href?: string
  /** `contain` — для кадров, которые нельзя обрезать: упаковка, схема. */
  fit?: 'contain'
}

export type BlogBlock = { text: Localized; photos: BlogPhoto[] }

export type BlogPost = {
  id: string
  /** `YYYY-MM-DD` либо пусто. Без даты страница не рисует строку даты. */
  date: string
  title: Localized
  blocks: BlogBlock[]
}

/** Есть ли у записи текст на языке: заголовок или хотя бы один абзац. Пробелы — не текст. */
function hasText(post: BlogPost, lang: Locale): boolean {
  return Boolean(post.title[lang].trim() || post.blocks.some((b) => b.text[lang].trim()))
}

/**
 * Записи, которые можно показать на этом языке (З-13).
 *
 * Перевода нет — записи на этом языке нет: русский текст на арабской странице
 * покупательница прочитать не может, и дата «24 СЕНТЯБРЯ 2026 Г.» над ним
 * выглядит сбоем. Не осталось ни одной — страница ведёт в каталог. Запись из
 * одних кадров без текста видна всем: чужого языка в ней нет.
 */
export function postsForLang(posts: BlogPost[], lang: Locale): BlogPost[] {
  return posts.filter(
    (post) =>
      hasText(post, lang) ||
      (LOCALES.every((l) => !hasText(post, l)) && post.blocks.some((b) => b.photos.length > 0)),
  )
}

/** Три языка и ничего больше: лишние ключи из входных данных отбрасываются. */
function localized(value: unknown): Localized {
  const v = (value ?? {}) as Partial<Record<string, unknown>>
  return {
    ru: String(v.ru ?? '').slice(0, 4000),
    en: String(v.en ?? '').slice(0, 4000),
    ar: String(v.ar ?? '').slice(0, 4000),
  }
}

/**
 * Ссылка кадра.
 *
 * Пускаем только свои пути и http(s). `//evil.example` отбрасывается
 * отдельной проверкой: браузер считает его абсолютным адресом чужого домена,
 * хотя выглядит он как локальный путь.
 */
function safeHref(value: unknown): string | undefined {
  const raw = String(value ?? '')
    .trim()
    .slice(0, 2048)
  if (/^\/(?!\/)/.test(raw) || /^https?:\/\//i.test(raw)) return raw
  return undefined
}

function photo(src: string, href: unknown, fit: unknown): BlogPhoto {
  const out: BlogPhoto = { src }
  const link = safeHref(href)
  if (link) out.href = link
  if (fit === 'contain') out.fit = 'contain'
  return out
}

const ADMIK_URL = process.env.ADMIK_BLOG_URL
/*
  Admik пускает витрину только по ключу: вход по Origin закрыт 22.10.2026 —
  этот заголовок подделывается одним curl. Ключ тот же, что у оформления
  заказа (`ADMIK_API_KEY`). Origin оставлен: по нему админка ставит
  CORS-заголовки ответа.
*/
const ADMIK_KEY = process.env.ADMIK_API_KEY?.trim() || null
const ADMIK_ORIGIN =
  process.env.ADMIK_ORIGIN || process.env.NEXT_PUBLIC_SITE_URL || 'https://glassowm.com'
/*
  Сколько секунд лента свежа — в памяти процесса на запросе и в кэше данных
  Next в перерисовке ISR — столько же, сколько каталог (`ADMIK_CATALOG_TTL`,
  по умолчанию 5 минут). Раньше запрос шёл с
  `no-store`, и каждый просмотр «Событий» тратил запрос общего ключа витрины:
  рассылка со ссылкой на блог или обход ботом выжигали ключ у оформления
  заказа (аудит D-09). Блог меняется раз в дни — новая запись появится на
  сайте не позже чем через TTL. В кэш Next кладёт только ответ 200: отказ
  админки пустую ленту не закрепляет.
*/
const BLOG_TTL = catalogTtl(process.env.ADMIK_CATALOG_TTL)
/*
  Повтор после сбоя — сразу и с коротким сроком, но только на быстрый сбой
  (пачка 9а+, как у каталога, lib/catalog-snapshot `retryNow`): сброшенное
  соединение, 5xx, ответ 200 без ленты. Не повторяются лимит ключа (429 —
  второй в том же окне гарантирован и жжёт ведро чтения, из которого живут
  расчёт корзины и подсказки), отказ ключа или запроса (401/403/400/404 —
  повтор их не починит) и таймаут (висящая админка повиснет и второй раз, а
  страница ждала бы 5 с вместо 2,5).

  Срок повтора — ради ответа 200 без ленты (тело не JSON, нет `data`): его
  Next в кэш кладёт, и с коротким сроком повтор считает его протухшим уже
  через 15 с и перечитывает в фоне, а не держит TTL. Срок страницы он не
  трогает: страница блога — `force-dynamic` и не кэшируется вовсе.
*/
const MISS_TTL = Math.min(BLOG_TTL, 15)
/*
  Ожидание ответа — не по скорости админки, а по терпению читателя: страница
  рендерится на сервере, и пока ответа нет, в браузере пусто. Ждать приходится
  только на холодном кэше (после перезапуска витрины): прогретая лента
  отдаётся сразу, а протухшая — сразу же, с обновлением в фоне. Таймаут не
  повторяется — худший случай 2,5 с.
*/
const TIMEOUT_MS = 2500
/*
  Admik отдаёт адреса кадров на своём домене, который смотрит в MinIO. Наружу
  MinIO не опубликован, поэтому путь переписывается на вход Caddy
  (`ADMIK_MEDIA_BASE=/admik-media`), который и отдаёт файл на чтение.
*/
const ADMIK_MEDIA_BASE = process.env.ADMIK_MEDIA_BASE

function mediaUrl(url: string): string {
  if (!ADMIK_MEDIA_BASE) return url
  const tail = url.match(/\/media\/(.+)$/)
  return tail ? `${ADMIK_MEDIA_BASE}/${tail[1]}` : url
}

/**
 * Запись в формате Storefront API → формат витрины.
 *
 * Фильтра по своим каталогам у адреса кадра нет и быть не может: после
 * подстановки `ADMIK_MEDIA_BASE` путь ведёт в `/admik-media`, а это вход
 * Caddy, а не наш каталог. Доверие тут основано на другом: адрес взят из
 * ответа Admik, к которому витрина ходит по петле на 127.0.0.1.
 */
function fromAdmik(value: unknown): BlogPost {
  const raw = (value ?? {}) as Record<string, unknown>
  const blocks = Array.isArray(raw.blocks) ? raw.blocks : []
  return {
    // Slug — он же устойчивый ключ списка: id записи в Admik витрине не виден.
    id: String(raw.slug ?? '').slice(0, 64) || `post-${Date.now().toString(36)}`,
    date: String(raw.date ?? '').slice(0, 10),
    title: localized(raw.title),
    blocks: blocks.slice(0, 100).map((b) => {
      const block = (b ?? {}) as Record<string, unknown>
      const photos = Array.isArray(block.photos) ? block.photos : []
      return {
        text: localized(block.text),
        photos: photos
          .map((p) => {
            const item = (p ?? {}) as Record<string, unknown>
            const src = typeof item.imageUrl === 'string' ? mediaUrl(item.imageUrl) : ''
            return src ? photo(src, item.href, item.fit) : null
          })
          .filter((p): p is BlogPhoto => p !== null)
          .slice(0, 24),
      }
    }),
  }
}

/**
 * Ответ админки о ленте — в том виде, в каком его разбирает чтение через
 * память (lib/catalog-snapshot, `missOf`): 5xx, сброшенное соединение и тело не
 * JSON — быстрый сбой `upstream` (повтор сразу); таймаут — `upstream` с
 * `timedOut` (без повтора); 429 — `rate`; остальные отказы (401/403/400/404) —
 * `refused` (без повтора). 200 без списка `data` — сбой «не того тела» (повтор).
 * `why` — для журнала.
 */
type FeedAnswer = {
  ok: boolean
  code?: string
  data?: unknown
  timedOut?: true
  retryAfter?: number
  fetchedAt?: number
  why: string
}

/**
 * Один запрос ленты. `revalidate` — срок кэша данных Next (перерисовка ISR);
 * без него — мимо кэша (`no-store`): запрос покупательницы, где лента живёт в
 * памяти процесса (см. шапку).
 */
async function askFeed(url: string, revalidate?: number): Promise<FeedAnswer> {
  const abort = new AbortController()
  // Ожидание — и на тело: зависшее посреди ответа тело страницу не держит.
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS)
  const work = (async (): Promise<FeedAnswer> => {
    const res = await fetch(url, {
      headers: {
        Origin: ADMIK_ORIGIN,
        Accept: 'application/json',
        ...(ADMIK_KEY ? { 'X-Storefront-Key': ADMIK_KEY } : {}),
      },
      ...(revalidate === undefined ? { cache: 'no-store' as const } : { next: { revalidate, tags: ['blog'] } }),
      signal: abort.signal,
    })
    // 5xx — быстрый сбой, повторить; 429 и прочие 4xx — нет (см. `MISS_TTL`).
    if (!res.ok) {
      const retryAfter = Number(res.headers.get('retry-after'))
      return {
        ok: false,
        code: res.status >= 500 ? 'upstream' : res.status === 429 ? 'rate' : 'refused',
        why: `HTTP ${res.status}`,
        ...(res.status === 429 && retryAfter > 0 ? { retryAfter } : {}),
      }
    }
    const body = (await res.json()) as { data?: unknown } | null
    const dated = Date.parse(res.headers.get('date') ?? '')
    // `data: []` — записей нет, это ответ; 200 без списка — сбой, а не «пусто» (проверяет `valid`).
    return {
      ok: true,
      data: body?.data,
      fetchedAt: Number.isFinite(dated) ? dated : Date.now(),
      why: Array.isArray(body?.data) ? 'ok' : '200 без списка data',
    }
  })()
  try {
    /* Своё ожидание и поверх `fetch` (пачка 9а8 после ревью, риск 4, как у
       lib/admik): обновляя протухшую запись кэша данных, Next наш `signal` не
       передаёт, и там, где отрисовка ждёт такое обновление (перерисовка ISR),
       висящая лента держала бы её до `headersTimeout` undici — 300 с. */
    return await withDeadline(work, TIMEOUT_MS)
  } catch (err) {
    // Таймаут — админка висит: не повторяем. Сброшенное соединение, тело не
    // JSON — повторяем.
    const late = abort.signal.aborted || (err as { name?: unknown } | null)?.name === 'TimeoutError'
    if (late) abort.abort()
    return late
      ? { ok: false, code: 'upstream', timedOut: true, why: `нет ответа за ${TIMEOUT_MS} мс` }
      : { ok: false, code: 'upstream', why: String(err) }
  } finally {
    clearTimeout(timer)
  }
}

/** Адрес ленты в памяти процесса. */
const FEED = '/blog'

/*
  Память ленты, места фоновых обновлений (общие с каталогом, реквизитами и
  соответствиями slug → uuid) и журнал — одни на процесс (lib/process-state).
  Берутся при каждом чтении, а не при загрузке модуля: так их сбрасывает тест.
*/
const reads = () => processState('blog.reads', () => new ReadLog())
const lanes = () => processState('admik.refresh-lanes', () => new Lanes())
const quiet = () => processState('blog.log-gate', () => new LogGate())

/** Чтение ленты → записи; лента не прочитана и копии нет — `null`. */
function postsOf(got: ReadResult<FeedAnswer> | { kind: 'young'; data: unknown }): BlogPost[] | null {
  const data = got.kind === 'young' || got.kind === 'good' ? got.data : got.kind === 'fresh' ? got.res.data : null
  return Array.isArray(data) ? data.map(fromAdmik) : null
}

/**
 * Записи для страницы блога. Админка не ответила, а удачной копии нет —
 * пустой список: страница скажет «Пока пусто», а не покажет чужое (см. шапку
 * файла). Без `ADMIK_BLOG_URL` (стенд, разработка) — тоже пусто.
 *
 * Запрос покупательницы (`liveRender` — правда) — через память процесса
 * (`readOnRequest`); перерисовка ISR и «не видно, что это» — через кэш данных,
 * как раньше: первый запрос со сроком `BLOG_TTL`, повтор — `MISS_TTL`. Правило
 * «не видно» — то же, что у каталога и реквизитов (повторное ревью 9а8):
 * запрос мимо кэша в перерисовке ISR сделал бы страницу динамической, а
 * обратная ошибка — всего лишь поведение до пачки.
 */
export async function getBlogPosts(): Promise<BlogPost[]> {
  if (!ADMIK_URL) return []
  const url = ADMIK_URL
  const live = liveRender() === true
  const tried: string[] = []
  const ask = async (retry: null | 'same' | 'short') => {
    const answer = await askFeed(url, live ? undefined : retry === null ? BLOG_TTL : MISS_TTL)
    tried.push(answer.why)
    return answer
  }
  const opts = { valid: Array.isArray, list: true, staleMs: (BLOG_TTL + 60) * 1000 }
  const got = live
    ? await readOnRequest(reads(), FEED, ask, { ...opts, youngMs: BLOG_TTL * 1000, lanes: lanes(), first: true })
    : await readThrough(reads(), FEED, ask, opts)
  const posts = postsOf(got)
  if (posts) return posts
  // Одна строка в минуту (как М-1; адрес у ленты один): при висящей админке «Пока пусто» видят все, кто зашёл.
  const why =
    tried.length > 0
      ? `${tried[0]}; ${tried[1] ? `повтор: ${tried[1]}` : 'без повтора'}`
      : got.kind === 'miss' && got.res
        ? `${got.res.why}; ответ общего запроса`
        : `${got.kind === 'miss' ? got.miss.kind : 'сбой'}; окно сбоя, без запроса`
  const gate = quiet().pass('blog')
  if (gate) {
    console.error(
      `[blog] лента админки не прочитана (${why}) — на странице «Пока пусто», админку спросим снова после окна сбоя${skippedNote(gate, quiet().windowMs)}`,
    )
  }
  return []
}
