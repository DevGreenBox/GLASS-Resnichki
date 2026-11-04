/**
 * Записи блога: откуда берутся и куда пишутся.
 *
 * Источников два, и это не дублирование.
 *
 * Основной — Storefront API админки Admik (`ADMIK_BLOG_URL`): туда клиент
 * складывает записи вместе с товарами, в одном рабочем месте. Витрина читает
 * их на каждый запрос и ничего у себя не хранит.
 *
 * Запасной — файл `blog.json` в `BLOG_DATA_DIR`, который правит встроенная
 * админка витрины. Он нужен ровно затем, чтобы блог не исчезал, когда админка
 * недоступна: её перезапуск или обновление не должны ронять страницу до 500.
 * Поэтому любая ошибка похода в Admik — таймаут, 502, мусор в ответе —
 * заканчивается чтением файла, а не исключением.
 *
 * Все границы данных здесь обрезаны по длине и количеству. Записи приходят
 * из внешней системы и из формы в браузере: без ограничений один пост на
 * сто тысяч символов съедает память на каждый запрос страницы.
 */

import fs from 'node:fs'
import path from 'node:path'
import { EVENTS_POSTS, type Localized } from '@/lib/events'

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
  /** `YYYY-MM-DD` либо пусто. Пустую дату страница показывает прочерком. */
  date: string
  title: Localized
  blocks: BlogBlock[]
}

/*
  Каталог данных вне кода приложения: при выкатке `.next` и `server.js`
  заменяются целиком, и всё, что лежало бы внутри, пропало бы вместе с ними.
  На проде это `/opt/glass-data`, у разработчика — `.blog-data` в корне.
*/
const DATA_DIR = process.env.BLOG_DATA_DIR || path.join(process.cwd(), '.blog-data')
const DATA_FILE = path.join(DATA_DIR, 'blog.json')

/** Куда админка кладёт загруженные кадры. Отдаёт их `/api/blog/media/[name]`. */
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads')

const EMPTY: Localized = { ru: '', en: '', ar: '' }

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

/**
 * Приведение того, что лежит в файле или пришло из админки витрины.
 *
 * Адреса кадров здесь ограничены своими каталогами (`/media` и
 * `/api/blog/media`): файл правит админка витрины, а она умеет загружать
 * только туда. Ссылка на чужой хост в `src` означала бы, что файл кто-то
 * подменил, и такой кадр лучше не показывать вовсе.
 */
function normalizePosts(value: unknown): BlogPost[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, 200).map((item, index) => {
    const raw = (item ?? {}) as Record<string, unknown>
    const blocks = Array.isArray(raw.blocks) ? raw.blocks : []
    return {
      id: String(raw.id ?? `post-${index}-${Date.now().toString(36)}`).slice(0, 64),
      date: String(raw.date ?? '').slice(0, 10),
      title: localized(raw.title),
      blocks: blocks.slice(0, 100).map((b) => {
        const block = (b ?? {}) as Record<string, unknown>
        const photos = Array.isArray(block.photos) ? block.photos : []
        return {
          text: localized(block.text ?? EMPTY),
          photos: photos
            .map((p) => {
              const item = (p && typeof p === 'object' ? p : { src: p }) as Record<string, unknown>
              return photo(String(item.src ?? ''), item.href, item.fit)
            })
            .filter((p) => /^\/(media|api\/blog\/media)\//.test(p.src))
            .slice(0, 24),
        }
      }),
    }
  })
}

/**
 * Записи из файла. Если файла нет — заготовка из `lib/events.ts`.
 *
 * Пустой блог на боевом домене выглядит как недоделка, поэтому пока записей
 * не завели, страница показывает съёмки с рамками вместо текста.
 */
export async function getPosts(): Promise<BlogPost[]> {
  try {
    const raw = await fs.promises.readFile(DATA_FILE, 'utf8')
    return normalizePosts(JSON.parse(raw))
  } catch {
    return EVENTS_POSTS.map((p) => ({
      id: p.id,
      date: p.date,
      title: { ...p.title },
      blocks: [
        {
          text: { ...p.body },
          photos: p.media.map((m) => ({
            src: m.src,
            ...(m.to ? { href: `/product/${m.to}` } : {}),
          })),
        },
      ],
    }))
  }
}

/**
 * Запись блога на диск.
 *
 * Пишем во временный файл и переименовываем: `rename` в пределах одной
 * файловой системы атомарен, и читающий запрос видит либо прежний файл
 * целиком, либо новый целиком. Прямая запись в `blog.json` оставила бы окно,
 * в котором `JSON.parse` падает на половине записей — а падение здесь
 * означает подмену всего блога заготовкой.
 */
export async function savePosts(input: unknown): Promise<BlogPost[]> {
  const posts = normalizePosts(input)
  await fs.promises.mkdir(DATA_DIR, { recursive: true })
  const tmp = `${DATA_FILE}.${Date.now()}.tmp`
  await fs.promises.writeFile(tmp, JSON.stringify(posts, null, 2), 'utf8')
  await fs.promises.rename(tmp, DATA_FILE)
  return posts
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
  админки запасные записи не закрепляет.
*/
const BLOG_TTL = (() => {
  const raw = Number(process.env.ADMIK_CATALOG_TTL)
  return Number.isFinite(raw) && raw >= 0 ? Math.trunc(raw) : 300
})()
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
 * Фильтра по каталогу, как в `normalizePosts`, здесь нет и быть не может:
 * после подстановки `ADMIK_MEDIA_BASE` путь ведёт в `/admik-media`, а это
 * вход Caddy, а не наш каталог. Доверие тут основано на другом: адрес взят
 * из ответа Admik, к которому витрина ходит по петле на 127.0.0.1.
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
 * Записи для страницы блога: сначала Admik, при любой осечке — файл.
 *
 * Таймаут 2,5 секунды выбран не по скорости админки, а по терпению читателя:
 * страница рендерится на сервере, и пока ответа нет, в браузере пусто. Лучше
 * показать запасные записи через две секунды, чем настоящие через тридцать.
 * Ждать приходится только на холодном кэше: прогретая лента отдаётся сразу,
 * а протухшая — сразу же, с обновлением в фоне (`BLOG_TTL`).
 */
export async function getBlogPosts(): Promise<BlogPost[]> {
  if (!ADMIK_URL) return getPosts()
  try {
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), 2500)
    const res = await fetch(ADMIK_URL, {
      headers: {
        Origin: ADMIK_ORIGIN,
        Accept: 'application/json',
        ...(ADMIK_KEY ? { 'X-Storefront-Key': ADMIK_KEY } : {}),
      },
      next: { revalidate: BLOG_TTL, tags: ['blog'] },
      signal: abort.signal,
    })
    clearTimeout(timer)
    if (!res.ok) throw new Error(`admik blog ${res.status}`)
    const body = (await res.json()) as { data?: unknown }
    return (Array.isArray(body.data) ? body.data : []).map(fromAdmik)
  } catch {
    return getPosts()
  }
}
