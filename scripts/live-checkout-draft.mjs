#!/usr/bin/env node
/**
 * Живой тест черновика оформления (ревью, С-1): настоящий браузер, production-сборка.
 *
 *   PLAYWRIGHT=/путь/к/node_modules/playwright node scripts/live-checkout-draft.mjs http://127.0.0.1:4771 [slug-товара]
 *
 * Заявок не создаёт: ответ `/api/manager-order` подставляет сам браузер, до сервера
 * запрос не доходит. Нужна запущенная сборка с этим товаром в каталоге
 * (по умолчанию `lash-glue`).
 *
 * Проверяет для России (менеджер по выбору) и ОАЭ (менеджер без выбора):
 *   1. заявка принята (200): черновика нет и при смене страны он не возвращается,
 *      новое открытие оформления не показывает чужих данных;
 *   2. «не знаем, дошла ли» (504): черновик цел, перезагрузка возвращает имя,
 *      на экране контакты и текст «не отправляйте сразу»;
 *   3. заявка не ушла (500): черновик цел;
 *   4. Россия: «Вернуться», пока заявка летит: поля заказа не стираются ни сразу, ни
 *      когда придёт ответ.
 *
 * Код выхода 1, если что-то не так.
 */
import { pathToFileURL } from 'node:url'

const base = process.argv[2]
const slug = process.argv[3] ?? 'lash-glue'
const lib = process.env.PLAYWRIGHT
if (!base || !lib) {
  console.error('нужны: PLAYWRIGHT=<путь к playwright> и адрес витрины первым аргументом')
  process.exit(2)
}
const { chromium } = await import(pathToFileURL(`${lib}/index.mjs`).href)

const NAME = 'Анна Тестова'
const PHONE = '+7 900 111-22-33'
const problems = []
const browser = await chromium.launch({ headless: true })

async function open(country, status) {
  const ctx = await browser.newContext({ locale: 'ru-RU', viewport: { width: 1440, height: 900 } })
  ctx.setDefaultNavigationTimeout(120000)
  await ctx.addInitScript((c) => {
    if (!localStorage.getItem('glass.store.v1')) {
      localStorage.setItem('glass.store.v1', JSON.stringify({ cart: [], favorites: [], favoritesAt: {}, currency: 'RUB', country: c, promo: null, regionAsked: true }))
    }
  }, country)
  await ctx.route('**/api/manager-order', (route) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(status === 200 ? { ok: true } : { error: 'upstream' }) }),
  )
  const page = await ctx.newPage()
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message.slice(0, 160)}`))
  await page.goto(`${base}/ru/product/${slug}`, { waitUntil: 'load' })
  await page.waitForTimeout(500)
  await page.locator('main button', { hasText: 'В корзину' }).first().evaluate((b) => b.click())
  await page.waitForTimeout(300)
  await page.goto(`${base}/ru/checkout`, { waitUntil: 'load' })
  return { ctx, page }
}

const draft = (page) => page.evaluate(() => sessionStorage.getItem('glass.checkout.draft'))
const value = (page, id) => page.evaluate((i) => document.getElementById(i)?.value ?? null, id)

/** До формы заявки: у России через «Оформить через менеджера», у ОАЭ она сразу. */
async function fillAndSend(page, country) {
  if (country === 'RU') {
    await page.waitForSelector('#co-name')
    await page.fill('#co-name', NAME)
    await page.fill('#co-phone', PHONE)
    await page.waitForTimeout(100)
    await page.locator('button', { hasText: /через менеджера/i }).first().click()
  }
  await page.waitForSelector('#mo-name')
  if (country !== 'RU') {
    await page.fill('#mo-name', NAME)
    await page.fill('#mo-phone', PHONE)
  }
  await page.waitForTimeout(100)
  await page.locator('[aria-labelledby=mo-title] button.btn').first().click()
}

const nameField = (country) => (country === 'RU' ? 'co-name' : 'mo-name')

for (const country of ['RU', 'AE']) {
  // 1. Принята.
  {
    const { ctx, page } = await open(country, 200)
    await fillAndSend(page, country)
    await page.waitForSelector('[role=status]', { timeout: 10000 })
    await page.waitForTimeout(300)
    if ((await draft(page)) !== null) problems.push(`${country}, принята: черновик остался`)
    // Смена страны заново запускает запись черновика.
    await page.locator('main [role=combobox]').first().click()
    await page.locator('[role=listbox] [role=option]', { hasText: 'Казахстан' }).first().click()
    await page.waitForTimeout(400)
    if ((await draft(page)) !== null) problems.push(`${country}, принята: смена страны вернула черновик`)
    await page.goto(`${base}/ru/catalog`, { waitUntil: 'load' })
    await page.goto(`${base}/ru/checkout`, { waitUntil: 'load' })
    await page.waitForTimeout(1000)
    const shown = await page.evaluate(() => [...document.querySelectorAll('main input, main textarea')].map((f) => f.value))
    if (shown.includes(NAME) || shown.includes(PHONE)) problems.push(`${country}, принята: новое открытие подставило данные`)
    await ctx.close()
  }
  // 2. Не знаем, дошла ли.
  {
    const { ctx, page } = await open(country, 504)
    await fillAndSend(page, country)
    await page.waitForFunction(() => document.body.textContent.includes('Не отправляйте'), null, { timeout: 10000 }).catch(() => problems.push(`${country}, 504: нет текста «Не отправляйте»`))
    if (!(await draft(page))?.includes(NAME)) problems.push(`${country}, 504: черновик стёрт`)
    if ((await page.locator('[aria-labelledby=mo-title] a[href^="tel:"], [aria-labelledby=mo-title] a[href^="mailto:"], [aria-labelledby=mo-title] a[href$="/info/contacts"]').count()) === 0) {
      problems.push(`${country}, 504: контактов на экране нет`)
    }
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector(`#${nameField(country)}`)
    await page.waitForTimeout(500)
    if ((await value(page, nameField(country))) !== NAME) problems.push(`${country}, 504: после перезагрузки имени нет`)
    await ctx.close()
  }
  // 3. Не ушла.
  {
    const { ctx, page } = await open(country, 500)
    await fillAndSend(page, country)
    await page.waitForTimeout(800)
    if (!(await draft(page))?.includes(NAME)) problems.push(`${country}, 500: черновик стёрт`)
    await ctx.close()
  }
}
// 4. «Вернуться», пока заявка летит: ответ придёт через 2 с и не должен стереть форму заказа.
{
  const { ctx, page } = await open('RU', 200)
  await ctx.unroute('**/api/manager-order')
  await ctx.route('**/api/manager-order', async (route) => {
    await new Promise((r) => setTimeout(r, 2000))
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }).catch(() => {})
  })
  await fillAndSend(page, 'RU')
  await page.waitForTimeout(200)
  await page.locator('button', { hasText: /Вернуться к оформлению/ }).first().click()
  await page.waitForSelector('#co-name')
  await page.waitForTimeout(2800)
  if ((await value(page, 'co-name')) !== NAME) problems.push('«Вернуться» в полёте: поле имени стёрто')
  if (!(await draft(page))?.includes(NAME)) problems.push('«Вернуться» в полёте: черновик стёрт')
  await ctx.close()
}
await browser.close()
console.log(JSON.stringify({ problems: problems.length, examples: problems.slice(0, 10) }, null, 1))
process.exit(problems.length > 0 ? 1 : 0)
