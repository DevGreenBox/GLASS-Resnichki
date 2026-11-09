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
 *   2. два действия подряд, быстрее ответа сервера, оба остаются в адресе;
 *   3. страница при этом не перезагружается, панель не закрывается;
 *   4. RSC-запросов на смену фильтра нет (ими и держался сбой);
 *   5. кэш ISR не запоминает строку запроса (`__PAGE__?{…}`): так на Next 16.2 терялся
 *      переход именно на тот фильтр, с которого страница перерисовалась.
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
await browser.close()

// 4. Кэш ISR: страница, перерисованная с запроса с фильтром, не должна его запоминать.
const html = await (await fetch(`${base}${path}?category=tools`)).text()
const key = /__PAGE__(\?\{[^]*?\})?\\?"/.exec(html)?.[1]
await sleep(500)
const clean = await (await fetch(base + path)).text()
const keyClean = /__PAGE__(\?\{[^]*?\})?\\?"/.exec(clean)?.[1]
if (keyClean) problems.push(`в кэше ISR застрял фильтр: __PAGE__${keyClean.slice(0, 60)}`)

if (count.navRsc > 0) problems.push(`RSC-запросов на смену фильтра: ${count.navRsc}`)
if (count.pageerrors > 0) problems.push(`pageerror: ${count.pageerrors}`)
console.log(JSON.stringify({ ...count, runs, keyWithFilter: key ?? null, keyClean: keyClean ?? null, problems: problems.length, examples: problems.slice(0, 8) }, null, 1))
process.exit(problems.length > 0 ? 1 : 0)
