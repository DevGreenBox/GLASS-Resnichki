/**
 * Прогрев кэша картинок после сборки.
 *
 * Next оптимизирует изображения по запросу: первый, кто попросит кадр в
 * нужном размере, ждёт, пока сервер его пересоберёт. На витрине это 22
 * картинки на главной, и на холодном кэше каждая стоит 100–450 мс, а на
 * двух ядрах прода — до 2 с. Платит за это первый посетитель после каждого
 * выката — ровно тот, кому мы меньше всего хотим показать пустые плитки.
 *
 * Скрипт проходит по картам сайта, вынимает из разметки картинки и
 * запрашивает их сам. Дальше кэш живёт месяц (minimumCacheTTL в
 * next.config), и живые посетители получают готовые файлы.
 *
 * ФОРМАТ. В ключ кэша Next входит формат ответа, а формат он выбирает по
 * заголовку `Accept` из `images.formats` конфига (`getSupportedMimeType` в
 * image-optimizer). Node `fetch` шлёт `Accept: *\/*`, и на него Next отдаёт
 * исходный JPEG — раньше скрипт грел именно его, а браузеры, которые просят
 * WebP, снова ждали пересборки (аудит D-08). Теперь каждая картинка
 * запрашивается с `Accept` на каждый формат из `images.formats` сборки
 * (`.next/required-server-files.json`; нет файла — `image/webp`, умолчание
 * Next), и ответ проверяется: пришёл не тот формат — так и пишем.
 *
 * ШИРИНЫ. В `srcset` у картинки до восьми ширин, а браузер берёт одну — по
 * `sizes` и плотности экрана. Греть все — это втрое больше пересборок на
 * двух ядрах, и большая часть их никому не нужна. Поэтому для каждой
 * картинки ширина выбирается так, как её выбрал бы браузер на типичных
 * экранах (`DEVICES`): Safari и Firefox берут первую ширину не меньше
 * нужной, Chrome — иногда предыдущую, если она «почти» подходит (правило
 * среднего геометрического); греем обе.
 *
 * Браузер не нужен: разбираем HTML регулярными выражениями, потому что нам
 * нужны только `srcset` и `sizes`, а они лежат в атрибутах готовой строкой.
 *
 * Запуск: node scripts/warm-images.mjs [базовый-адрес]
 * По умолчанию http://localhost:3000 — то есть сразу после `next start`.
 * Повторный запуск должен показать «уже в кэше» почти у всех.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const BASE = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
const CONCURRENCY = 4

/**
 * Экраны, под которые браузер выбирает ширину: ширина окна в CSS-пикселях и
 * плотность. Телефоны — большая часть покупателей; планшет; ноутбук,
 * MacBook и монитор.
 */
const DEVICES = [
  { width: 360, dpr: 3 },
  { width: 375, dpr: 2 },
  { width: 390, dpr: 3 },
  { width: 430, dpr: 3 },
  { width: 768, dpr: 2 },
  { width: 1366, dpr: 1 },
  { width: 1440, dpr: 2 },
  { width: 1920, dpr: 1 },
]

/** Форматы из конфига сборки — тот же список, по которому выбирает Next. */
function imageFormats() {
  const here = path.dirname(fileURLToPath(import.meta.url))
  for (const file of [
    path.join(process.cwd(), '.next', 'required-server-files.json'),
    path.join(here, '..', '.next', 'required-server-files.json'),
  ]) {
    try {
      const formats = JSON.parse(fs.readFileSync(file, 'utf8'))?.config?.images?.formats
      if (Array.isArray(formats) && formats.length) return formats
    } catch {
      // Нет сборки рядом — берём умолчание Next.
    }
  }
  return ['image/webp']
}

/**
 * `Accept`, на который Next отдаст именно этот формат: он первый и с полным
 * весом, остальное — ниже. Как у браузера, который этот формат понимает.
 */
const acceptFor = (format) => `${format},image/*;q=0.8,*/*;q=0.5`

const text = async (url) => {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  return res.text()
}

/** Адреса страниц берём из карты сайта: она уже перечисляет всё, что есть. */
async function routes() {
  const xml = await text(`${BASE}/sitemap.xml`)
  const found = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
  return [...new Set(found.map((u) => new URL(u).pathname))]
}

const attr = (tag, names) => {
  for (const name of names) {
    const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`, 'i'))
    if (m) return m[1].replace(/&amp;/g, '&')
  }
  return null
}

/** Кандидаты `srcset`: адрес и ширина (`640w`) или плотность (`2x`). */
function candidates(srcset) {
  return srcset
    .split(/,\s+/)
    .map((part) => {
      const [url, d = '1x'] = part.trim().split(/\s+/)
      const n = Number.parseFloat(d)
      return d.endsWith('w') ? { url, w: n } : { url, x: n }
    })
    .filter((c) => c.url.startsWith('/_next/image?') && Number.isFinite(c.w ?? c.x))
}

/**
 * Ширина слота по `sizes` на экране шириной `vw`: первое совпавшее условие
 * `(max-width|min-width: Npx)`, иначе последнее значение без условия, иначе
 * 100vw (так по стандарту). Единицы — vw и px; другого на витрине нет.
 */
function slotWidth(sizes, vw) {
  for (const entry of (sizes ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const m = entry.match(/^(?:\((max|min)-width:\s*(\d+(?:\.\d+)?)px\)\s*)?(\d+(?:\.\d+)?)(vw|px)$/)
    if (!m) continue
    const [, kind, edge, value, unit] = m
    if (kind === 'max' && !(vw <= Number(edge))) continue
    if (kind === 'min' && !(vw >= Number(edge))) continue
    return unit === 'vw' ? (vw * Number(value)) / 100 : Number(value)
  }
  return vw
}

/**
 * Что браузер запросит на экране `device`. Кандидаты по возрастанию
 * плотности; берётся первый не ниже плотности экрана (Safari, Firefox), а
 * Chrome берёт предыдущий, если среднее геометрическое их плотностей не ниже
 * плотности экрана. Не нашлось — самый крупный.
 */
function picked(list, sizes, device) {
  const slot = slotWidth(sizes, device.width)
  const dense = list
    .map((c) => ({ url: c.url, density: c.w !== undefined ? c.w / slot : c.x }))
    .sort((a, b) => a.density - b.density)
  const i = dense.findIndex((c) => c.density >= device.dpr)
  if (i === -1) return [dense.at(-1).url]
  const out = [dense[i].url]
  if (i > 0 && Math.sqrt(dense[i - 1].density * dense[i].density) >= device.dpr) out.push(dense[i - 1].url)
  return out
}

/** Адреса оптимизированных картинок, которые браузеры запросят на этой странице. */
function imagesIn(html) {
  const found = new Set()
  // <img srcSet sizes> и <link rel="preload" as="image" imageSrcSet imageSizes>.
  for (const [tag] of html.matchAll(/<(?:img|link)\s[^>]*>/gi)) {
    const srcset = attr(tag, ['srcset', 'imagesrcset'])
    if (!srcset) {
      const src = attr(tag, ['src'])
      if (src?.startsWith('/_next/image?')) found.add(src)
      continue
    }
    const list = candidates(srcset)
    if (!list.length) continue
    const sizes = attr(tag, ['sizes', 'imagesizes'])
    for (const device of DEVICES) for (const url of picked(list, sizes, device)) found.add(url)
  }
  return found
}

async function run(tasks, worker) {
  const queue = [...tasks]
  const workers = Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
    for (let item = queue.shift(); item; item = queue.shift()) await worker(item)
  })
  await Promise.all(workers)
}

const started = Date.now()
const formats = imageFormats()
const paths = await routes()
const urls = new Set()

await run(paths, async (p) => {
  try {
    for (const img of imagesIn(await text(BASE + p))) urls.add(img)
  } catch (e) {
    console.warn('пропущено:', p, String(e.message))
  }
})

const jobs = [...urls].flatMap((u) => formats.map((format) => ({ u, format })))
let made = 0
let cached = 0
let failed = 0
let wrong = 0
await run(jobs, async ({ u, format }) => {
  try {
    const res = await fetch(BASE + u, { headers: { accept: acceptFor(format) }, signal: AbortSignal.timeout(30_000) })
    await res.arrayBuffer()
    if (!res.ok) return void failed++
    const type = res.headers.get('content-type') ?? ''
    if (!type.startsWith(format)) {
      wrong++
      console.warn(`не тот формат: ждали ${format}, пришёл ${type || '—'} — ${u}`)
    }
    if (res.headers.get('x-nextjs-cache') === 'HIT') cached++
    else made++
  } catch {
    failed++
  }
})

console.log(
  `картинок ${urls.size} × форматов ${formats.length} (${formats.join(', ')}) на ${paths.length} страницах: ` +
    `собрано ${made}, уже в кэше ${cached}` +
    (failed ? `, не удалось ${failed}` : '') +
    (wrong ? `, не тот формат ${wrong}` : '') +
    ` — ${((Date.now() - started) / 1000).toFixed(1)} с`,
)
