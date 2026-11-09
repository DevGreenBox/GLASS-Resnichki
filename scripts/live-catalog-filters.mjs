#!/usr/bin/env node
/**
 * Живой тест фильтров каталога (З-5): настоящий браузер, production-сборка.
 *
 *   PLAYWRIGHT=/путь/к/node_modules/playwright node scripts/live-catalog-filters.mjs http://127.0.0.1:4751 [заходов]
 *
 * Сборка нужна запущенная и с каталогом, где есть разделы «Уход» и «Инструменты»
 * и хотя бы две длины. Ходит только за страницами и не отправляет заказов, но на
 * боевой сайт его не направляйте: сотни заходов подряд. RSC-ответы задерживаются
 * на RSC_LAG мс (по умолчанию 300): так сбой виден и на локальной сборке.
 *
 * Проверяет то, что покупательница считает потерянным нажатием:
 *   1. галочка, адрес и число товаров меняются сразу, на любой категории и сбросе;
 *   2. два действия подряд, быстрее ответа сервера, оба остаются в адресе; четыре нажатия
 *      по разным параметрам при замедлении процессора ×6 и ×10 тоже все остаются
 *      (С-3 ревью: коммит прошлого нажатия откатывал адрес, и следующее его теряло);
 *   3. страница при этом не перезагружается, панель не закрывается;
 *   4. RSC-запросов на смену фильтра нет (ими и держался сбой);
 *   5. ключ сегмента в копии страницы чистый (`__PAGE__` без `?{…}`): так на Next 16.2 терялся
 *      переход именно на тот фильтр, с которого страница перерисовалась. Это не значит, что
 *      копия не помнит запрос: Flight-поле `q` пишет строку запроса той перерисовки
 *      (поведение Next, ревью, мелочь 1), оно выводится в итог как `flightQ` и ошибкой не считается.
 *
 * Код выхода 1, если что-то не так.
 */
import { pathToFileURL } from 'node:url'

const base = process.argv[2]
const runs = Number(process.argv[3] ?? 10)
const path = `/${process.env.LANG_PATH ?? 'ru'}/catalog`
const lib = process.env.PLAYWRIGHT
if (!base || !lib) {
  console.error('нужны: PLAYWRIGHT=<путь к playwright> и адрес витрины первым аргументом')
  process.exit(2)
}
const { chromium } = await import(pathToFileURL(`${lib}/index.mjs`).href)

const LABELS = { tools: 'Инструменты', care: 'Уход', lashes: 'Ресницы', all: 'Весь каталог', filters: 'Фильтры', reset: 'Сбросить' }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const RSC_LAG = Number(process.env.RSC_LAG ?? 300)
const problems = []
const count = { presses: 0, reloads: 0, navRsc: 0, pageerrors: 0 }

const browser = await chromium.launch({ headless: true })

async function open(query = '') {
  const ctx = await browser.newContext({ locale: 'ru-RU', viewport: { width: 1440, height: 900 } })
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem('glass.store.v1', JSON.stringify({ cart: [], favorites: [], favoritesAt: {}, currency: 'RUB', country: 'RU', promo: null, regionAsked: true }))
    } catch {
      /* хранилище запрещено: окно региона проверяют другие тесты */
    }
  })
  // Настоящая сеть: сбой виден, только когда ответ RSC идёт дольше, чем пауза между нажатиями.
  await ctx.route('**/*', async (route) => {
    const r = route.request()
    if (r.url().includes('_rsc=') || r.headers().rsc === '1') await sleep(RSC_LAG)
    return route.fallback().catch(() => {})
  })
  const page = await ctx.newPage()
  let documents = 0
  let rsc = 0
  page.on('pageerror', () => {
    count.pageerrors += 1
  })
  page.on('request', (r) => {
    const h = r.headers()
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) documents += 1
    else if ((h.rsc === '1' || r.url().includes('_rsc=')) && !h['next-router-prefetch']) rsc += 1
  })
  await page.goto(base + path + query, { waitUntil: 'domcontentloaded' })
  const button = page.locator('button', { hasText: LABELS.filters }).first()
  await button.waitFor({ state: 'visible', timeout: 20000 })
  for (let i = 0; i < 60; i += 1) {
    await button.click({ timeout: 4000 }).catch(() => {})
    if (await page.evaluate(() => document.querySelector('dialog.drawer')?.open === true)) break
    await sleep(50)
  }
  return {
    ctx,
    page,
    settled: async () => {
      if (documents > 1) count.reloads += documents - 1
      count.navRsc += rsc
      const reloaded = documents > 1
      documents = 1
      rsc = 0
      return reloaded
    },
  }
}

const state = (page) =>
  page.evaluate(() => {
    const dlg = document.querySelector('dialog.drawer')
    const checked = [...(dlg?.querySelectorAll('input[type=radio]') ?? [])].find((r) => r.checked)
    return { search: location.search, radio: checked?.closest('label')?.textContent?.trim() ?? null, open: dlg?.open ?? null }
  })

async function expectState(page, name, want) {
  const t0 = Date.now()
  for (;;) {
    const s = await state(page).catch(() => null)
    if (s && want(s)) return true
    if (Date.now() - t0 > 3000) {
      problems.push(`${name}: за 3 с не применилось, ${JSON.stringify(s)}`)
      return false
    }
    await sleep(25)
  }
}

const radio = (page, key) => page.locator('dialog.drawer label', { hasText: LABELS[key] }).first().click({ timeout: 6000, noWaitAfter: true })
const isCategory = (key) => (s) => (key === 'all' ? !s.search.includes('category=') : s.search.includes(`category=${key}`)) && s.radio === LABELS[key]

for (let run = 0; run < runs; run += 1) {
  // 1. Каждая категория, с чистого адреса и с фильтра.
  for (const [query, key] of [['', 'tools'], ['', 'care'], ['?category=care', 'all'], ['?category=care', 'tools']]) {
    const { ctx, page, settled } = await open(query)
    count.presses += 1
    await radio(page, key)
    await expectState(page, `категория ${key} из «${query}»`, isCategory(key))
    if (await settled()) problems.push(`категория ${key}: страница перезагрузилась`)
    await ctx.close()
  }
  // Сброс, когда страница открыта сразу с фильтром.
  {
    const { ctx, page, settled } = await open('?category=care')
    count.presses += 1
    await page.locator('dialog.drawer button', { hasText: LABELS.reset }).first().click({ timeout: 6000, noWaitAfter: true })
    await expectState(page, 'сброс', isCategory('all'))
    if (await settled()) problems.push('сброс: страница перезагрузилась')
    await ctx.close()
  }
  // 2. Быстрая очередь категорий: побеждает последняя, панель открыта.
  {
    const { ctx, page, settled } = await open()
    const order = ['tools', 'care', 'lashes', 'all', 'tools', 'all', 'care', 'tools']
    for (const key of order) {
      count.presses += 1
      await radio(page, key)
    }
    await expectState(page, 'очередь категорий', (s) => isCategory('tools')(s) && s.open === true)
    await sleep(600)
    if (await settled()) problems.push('очередь категорий: страница перезагрузилась')
    await ctx.close()
  }
  // 3. Длина и сразу категория: остаются обе.
  {
    const { ctx, page, settled } = await open()
    count.presses += 2
    await page.locator('dialog.drawer button.chip').first().click({ timeout: 6000, noWaitAfter: true })
    await radio(page, 'lashes')
    await expectState(page, 'длина и категория', (s) => s.search.includes('category=lashes') && s.search.includes('length=') && s.open === true)
    await sleep(600)
    if (await settled()) problems.push('длина и категория: страница перезагрузилась')
    await ctx.close()
  }
}

// Четыре настоящих нажатия мышью по разным параметрам под замедлением процессора.
for (const [rate, gap] of [[6, 60], [6, 100], [10, 60], [10, 100]]) {
  const { ctx, page, settled } = await open()
  const cdp = await ctx.newCDPSession(page)
  await sleep(300)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate })
  for (let i = 0; i < 6; i += 1) {
    const points = await page.evaluate(() => {
      const d = document.querySelector('dialog.drawer')
      const chips = [...d.querySelectorAll('button.chip')]
      const labels = [...d.querySelectorAll('label')]
      const pick = (t) => labels.find((l) => l.textContent.includes(t))
      return [chips[0], chips[1], pick('наличии'), pick('Ресницы')].map((e) => {
        const r = e.getBoundingClientRect()
        return { x: r.x + Math.min(r.width / 2, 40), y: r.y + r.height / 2 }
      })
    })
    count.presses += points.length
    await Promise.all(points.map((p, n) => sleep(n * gap).then(() => page.mouse.click(p.x, p.y))))
    await sleep(600 + 150 * rate)
    const search = await page.evaluate(() => location.search)
    const p = new URLSearchParams(search)
    if ((p.get('length') ?? '').split(',').filter(Boolean).length !== 2 || p.get('stock') !== '1' || p.get('category') !== 'lashes') {
      problems.push(`×${rate}, ${gap} мс: нажатие потеряно, адрес ${decodeURIComponent(search).slice(0, 80)}`)
    }
    await page.locator('dialog.drawer button', { hasText: LABELS.reset }).first().click({ timeout: 10000, noWaitAfter: true })
    await expectState(page, `сброс при ×${rate}`, (s) => s.search === '')
    await sleep(200 + 120 * rate)
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  if (await settled()) problems.push(`×${rate}, ${gap} мс: страница перезагрузилась`)
  await ctx.close()
}
await browser.close()

// 4. Ключ сегмента в копии страницы: без строки запроса. Поле `q` только показываем.
const html = await (await fetch(`${base}${path}?category=tools`)).text()
const key = /__PAGE__(\?\{[^]*?\})?\\?"/.exec(html)?.[1]
await sleep(500)
const clean = await (await fetch(base + path)).text()
const keyClean = /__PAGE__(\?\{[^]*?\})?\\?"/.exec(clean)?.[1]
if (keyClean) problems.push(`в ключе сегмента застрял фильтр: __PAGE__${keyClean.slice(0, 60)}`)
const flightQ = /\\?"q\\?":\\?"([^"\\]*)/.exec(clean)?.[1] ?? null

if (count.navRsc > 0) problems.push(`RSC-запросов на смену фильтра: ${count.navRsc}`)
if (count.pageerrors > 0) problems.push(`pageerror: ${count.pageerrors}`)
console.log(JSON.stringify({ ...count, runs, keyWithFilter: key ?? null, keyClean: keyClean ?? null, flightQ, problems: problems.length, examples: problems.slice(0, 8) }, null, 1))
process.exit(problems.length > 0 ? 1 : 0)
