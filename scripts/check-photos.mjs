/**
 * Проверка, что витрина не трогает снимки.
 *
 * Требование заказчика: цвет на сайте должен совпадать с цветом в файле,
 * который он подготовил и загрузил. Сайт не имеет права ничего исправлять
 * сам. Раньше он исправлял: оптимизатор Next пересобирал каждый кадр в webp
 * качества 75 и попутно выбрасывал цветовой профиль (см. next.config.ts).
 *
 * Проверять это глазами нельзя — сдвиг оттенка виден только рядом с
 * оригиналом и только на хорошем экране. Поэтому сверяем байты: скрипт
 * обходит карту сайта, собирает все адреса картинок из готовой разметки,
 * скачивает каждую с работающей витрины и сравнивает с файлом на диске.
 *
 * Совпали байты — значит не изменилось ничего: ни цвет, ни профиль, ни
 * резкость, ни кадрирование. Разошлись — значит между public/ и браузером
 * снова кто-то встал, и его надо убрать.
 *
 * Запуск: node scripts/check-photos.mjs [базовый-адрес]
 * По умолчанию http://localhost:3000 — то есть сразу после `next start`.
 * Код возврата 1 при любом расхождении, чтобы годилось для выката.
 */
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

const BASE = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
const ROOT = new URL('../public/', import.meta.url)
const CONCURRENCY = 4

const sum = (buf) => createHash('sha1').update(buf).digest('hex')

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

/**
 * Снимки из готовой разметки: src, srcset и постеры видео. Ищем именно то,
 * что уедет в браузер, а не то, что лежит в исходниках, — иначе проверка не
 * заметила бы как раз ту подмену, ради которой её написали.
 */
function imagesIn(html) {
  const urls = [...html.matchAll(/["'(](\/media\/[^"'\s)]+?\.(?:jpe?g|png|webp|avif))/gi)].map(
    (m) => m[1],
  )
  // Адрес оптимизатора здесь не должен встречаться вовсе: он и означает, что
  // кадр пересобирают на лету.
  const optimized = [...html.matchAll(/\/_next\/image\?[^"'\s]+/g)].map((m) => m[0])
  return { urls, optimized }
}

async function run(tasks, worker) {
  const queue = [...tasks]
  const workers = Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
    for (let item = queue.shift(); item; item = queue.shift()) await worker(item)
  })
  await Promise.all(workers)
}

const paths = await routes()
const urls = new Set()
const rebuilt = new Set()

await run(paths, async (path) => {
  try {
    const { urls: found, optimized } = imagesIn(await text(BASE + path))
    for (const u of found) urls.add(u)
    for (const o of optimized) rebuilt.add(`${path} → ${o.slice(0, 90)}`)
  } catch (e) {
    console.warn('пропущено:', path, String(e.message))
  }
})

const bad = []
let ok = 0

await run([...urls], async (u) => {
  try {
    const res = await fetch(BASE + u)
    if (!res.ok) return bad.push(`${u} — витрина ответила ${res.status}`)
    const served = Buffer.from(await res.arrayBuffer())
    const source = await readFile(new URL('.' + decodeURIComponent(u), ROOT))
    if (sum(served) === sum(source)) return void ok++
    bad.push(
      `${u} — отдано ${served.length} Б, в файле ${source.length} Б; ` +
        `тип ${res.headers.get('content-type')}`,
    )
  } catch (e) {
    bad.push(`${u} — ${e.message}`)
  }
})

for (const r of rebuilt) console.error('пересобирается на лету:', r)
for (const b of bad) console.error('изменено:', b)

const clean = !bad.length && !rebuilt.size
console.log(
  clean
    ? `снимки не изменены: ${ok} файлов на ${paths.length} страницах отданы байт в байт`
    : `расхождений: ${bad.length + rebuilt.size} (совпало ${ok} из ${urls.size})`,
)
process.exit(clean ? 0 : 1)
