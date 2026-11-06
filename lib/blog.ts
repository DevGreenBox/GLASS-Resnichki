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
 * править некому, либо рамки. Прогретая лента от сбоя не пустеет: протухшую
 * Next отдаёт сразу и обновляет в фоне, а неудачное обновление прежнюю не
 * заменяет (в кэш данных кладётся только ответ 200).
 *
 * Все границы данных здесь обрезаны по длине и количеству. Записи приходят
 * из внешней системы: без ограничений один пост на сто тысяч символов съедает
 * память на каждый запрос страницы.
 */

import type { Localized } from '@/lib/events'
import { withDeadline } from './deadline.ts'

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
  Сколько секунд лента живёт в кэше данных Next — столько же, сколько каталог
  (`ADMIK_CATALOG_TTL`, по умолчанию 5 минут). Раньше запрос шёл с
  `no-store`, и каждый просмотр «Событий» тратил запрос общего ключа витрины:
  рассылка со ссылкой на блог или обход ботом выжигали ключ у оформления
  заказа (аудит D-09). Блог меняется раз в дни — новая запись появится на
  сайте не позже чем через TTL. В кэш Next кладёт только ответ 200: отказ
  админки пустую ленту не закрепляет.
*/
const BLOG_TTL = (() => {
  const raw = Number(process.env.ADMIK_CATALOG_TTL)
  return Number.isFinite(raw) && raw >= 0 ? Math.trunc(raw) : 300
})()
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
 * Ответ админки: лента или почему её нет — для журнала, и стоит ли повторить
 * сразу (`retry`: быстрый сбой, см. `MISS_TTL`).
 */
type Feed = { ok: true; posts: BlogPost[] } | { ok: false; why: string; retry: boolean }

async function readFeed(url: string, revalidate: number): Promise<Feed> {
  const abort = new AbortController()
  // Ожидание — и на тело: зависшее посреди ответа тело страницу не держит.
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS)
  const work = (async (): Promise<Feed> => {
    const res = await fetch(url, {
      headers: {
        Origin: ADMIK_ORIGIN,
        Accept: 'application/json',
        ...(ADMIK_KEY ? { 'X-Storefront-Key': ADMIK_KEY } : {}),
      },
      next: { revalidate, tags: ['blog'] },
      signal: abort.signal,
    })
    // 5xx — быстрый сбой, повторить; 429 и прочие 4xx — нет (см. `MISS_TTL`).
    if (!res.ok) return { ok: false, why: `HTTP ${res.status}`, retry: res.status >= 500 }
    const body = (await res.json()) as { data?: unknown } | null
    // `data: []` — записей нет, это ответ; 200 без списка — сбой, а не «пусто».
    if (!Array.isArray(body?.data)) return { ok: false, why: '200 без списка data', retry: true }
    return { ok: true, posts: body.data.map(fromAdmik) }
  })()
  try {
    /* Своё ожидание и поверх `fetch` (пачка 9а8 после ревью, риск 4, как у
       lib/admik): обновляя протухшую запись кэша данных, Next наш `signal` не
       передаёт, и там, где отрисовка ждёт такое обновление (перерисовка ISR),
       висящая лента держала бы её до `headersTimeout` undici — 300 с. Сейчас
       `/events` динамическая, и её ответ фоновое обновление не держит; это
       страховка того же ожидания, а не новое. */
    return await withDeadline(work, TIMEOUT_MS)
  } catch (err) {
    // Таймаут — админка висит: не повторяем. Сброшенное соединение, тело не
    // JSON — повторяем.
    const late = abort.signal.aborted || (err as { name?: unknown } | null)?.name === 'TimeoutError'
    if (late) abort.abort()
    return late ? { ok: false, why: `нет ответа за ${TIMEOUT_MS} мс`, retry: false } : { ok: false, why: String(err), retry: true }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Записи для страницы блога. Админка не ответила и на повтор — пустой
 * список: страница скажет «Пока пусто», а не покажет чужое (см. шапку файла).
 * Без `ADMIK_BLOG_URL` (стенд, разработка) — тоже пусто.
 */
export async function getBlogPosts(): Promise<BlogPost[]> {
  if (!ADMIK_URL) return []
  const first = await readFeed(ADMIK_URL, BLOG_TTL)
  if (first.ok) return first.posts
  const again = first.retry ? await readFeed(ADMIK_URL, MISS_TTL) : null
  if (again?.ok) return again.posts
  console.error(
    `[blog] лента админки не прочитана (${first.why}; ${again ? `повтор: ${again.why}` : 'без повтора'}) — на странице «Пока пусто», следующий просмотр спросит снова`,
  )
  return []
}
