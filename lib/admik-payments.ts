/**
 * Способы онлайн-оплаты из админки Admik: `GET /payments/providers`.
 *
 * Чем платить — Т-Банком или Продамусом — решает покупатель, а какие способы
 * вообще есть, решает магазин в админке. Витрина показывает её список, своего
 * у неё нет. На ручку выдачи ссылки список не влияет: она всегда
 * `/payments/init`, и без выбора способ берёт админка (см. `initPayment` в
 * lib/admik.ts).
 *
 * СТРАНА. Список у каждой страны покупателя свой (docs/35 §5-тер админки:
 * России — Т-Банк, остальным — Продамус): `?country=RU`. Без страны админка
 * отдаёт правило «остальных стран» (`*`). Страну покупателя знает только
 * браузер, поэтому страницам уходят списки сразу всех стран, где заказ
 * оформляется на сайте (`getCountryProviders`), — их пять, и смена страны на
 * оформлении меняет список без запроса из браузера.
 *
 * КЭШ — своя память процесса, минута на страну (`RefreshCache` из
 * lib/ttl-cache), а не кэш `fetch` Next. Тот, когда запись протухла, запускал
 * фоновое обновление на каждый просмотр, заставший её протухшей: пятьдесят
 * просмотров оформления сразу после срока — 300 запросов в админку под общим
 * ключом, 294 одновременно (3-load.md, L-03). Теперь:
 *   • в срок — из памяти; срок вышел — одно обновление на страну, остальные
 *     просмотры ждут его же (не дольше `TIMEOUT_MS`). Ключ — код страны,
 *     поэтому список России покупателю из Беларуси не достанется;
 *   • запоминается только ответ 200. Пока админка старая (ручки списка нет)
 *     или модуль оплаты выключен, 404 повторяется на каждой отрисовке
 *     оформления — это шесть запросов на петле (пять стран и список без
 *     страны), зато выбор появится сам, как только админку обновят;
 *   • обновление не удалось (не 200, сеть, таймаут, мусор) — прежний список
 *     (stale-if-error) и предупреждение в журнал; спросить снова — через
 *     `RETRY_MS`. Поэтому способ, выключенный в админке вместе со всем
 *     модулем, и откат админки на версию без выбора витрина не увидит, пока
 *     жив процесс. Последствия закрыты в другом месте: админка откажет в
 *     способе, которого не предлагает (422), а `initPayment` не отдаст ссылку,
 *     выданную не тем способом, что выбран.
 *
 * СБОЙ — НЕ ПАДЕНИЕ. На холодном кэше 404, сеть, таймаут, мусор в ответе —
 * пустой список: выбора на экране нет, и способ по умолчанию берёт админка —
 * тот же, что предлагает магазин, а не Т-Банк наугад. Ждём недолго
 * (`TIMEOUT_MS`): без списка страница рисуется, и держать покупателя перед
 * пустым экраном ради выбора способа незачем.
 *
 * ПУСТОЙ СПИСОК — НЕ СБОЙ. `{ providers: [] }` от админки значит: онлайн-оплаты
 * у этой страны нет (`NO_ONLINE`). Тогда витрина не предлагает «Оплатить» и не
 * просит ссылку — админка всё равно откажет 422.
 */

import { cache } from 'react'
import { admik } from './admik'
import { NO_ONLINE, NO_PROVIDERS, isProviderCode, type CountryProviders, type PaymentProviders } from './checkout'
import { paymentCountry } from './checkout-pay'
import { servedOnline } from './checkout-delivery'
import { COUNTRIES } from './i18n'
import { RefreshCache } from './ttl-cache'
import { parseOptions, type CountryOptions, type PayOption } from './pay-options'

if (typeof window !== 'undefined') {
  throw new Error('lib/admik-payments: серверный модуль не должен попадать в браузер')
}

/** Сколько список страны живёт в памяти. */
const TTL_MS = 60_000

/** После сбоя обновления прежний список отдаётся без запроса ещё столько. */
const RETRY_MS = 15_000

/** Петля админки отвечает за миллисекунды; дольше — значит, она занята или лежит. */
const TIMEOUT_MS = 2500

type AdmikProviders = { providers?: unknown; default?: unknown }

/**
 * Память списков — одна на процесс, на `globalThis`: страницы и ручка заказа —
 * разные точки входа сборки, и модуль мог бы оказаться у каждой свой.
 */
const MEMO = Symbol.for('glass.payment-providers')

function memo(): RefreshCache<PaymentProviders> {
  const g = globalThis as { [MEMO]?: RefreshCache<PaymentProviders> }
  return (g[MEMO] ??= new RefreshCache<PaymentProviders>(TTL_MS, RETRY_MS, Date.now, (key, ageMs) =>
    console.warn(
      `[admik] /payments/providers${key ? `?country=${key}` : ''}: список не обновился — отдаём прежний (${Math.round(ageMs / 1000)} с), повтор через ${RETRY_MS / 1000} с`,
    ),
  ))
}

/** Ответ админки → список; сбой и мусор — `undefined` (тогда — прежний или `NO_PROVIDERS`). */
async function fetchProviders(code: string | undefined): Promise<PaymentProviders | undefined> {
  // Без `revalidate`: кэш — своя память выше, кэш `fetch` Next здесь не нужен.
  const res = await admik<AdmikProviders>(`/payments/providers${code ? `?country=${code}` : ''}`, {
    timeoutMs: TIMEOUT_MS,
  })
  if (!res.ok || !res.data || !Array.isArray(res.data.providers)) return undefined
  // Админка ответила пустым списком — онлайн-оплаты у страны нет, это ответ.
  if (!res.data.providers.length) return NO_ONLINE

  const providers = [...new Set(res.data.providers.filter(isProviderCode))]
  if (!providers.length) return NO_PROVIDERS

  const preferred = res.data.default
  return {
    providers,
    default: isProviderCode(preferred) && providers.includes(preferred) ? preferred : providers[0],
  }
}

/**
 * Список способов для покупателя из `country` — страниц и ручек оплаты.
 * Страна не код ISO или не передана — список без страны (правило `*`).
 * `cache` из React, как у реквизитов продавца: сколько бы частей страницы ни
 * спросили список той же страны, в админку уходит одно обращение на запрос.
 *
 * Код не по форме выбрасываем, повтор — тоже: одна и та же радиокнопка дважды
 * — это два одинаковых пункта, между которыми нечего выбирать. Способ по
 * умолчанию не из списка — значит, отмечаем первый: отмеченным должен быть
 * пункт, который покупатель видит.
 */
export const getPaymentProviders = cache(async (country?: string): Promise<PaymentProviders> => {
  const code = paymentCountry(country)
  return (await memo().load(code ?? '', () => fetchProviders(code))) ?? NO_PROVIDERS
})

/**
 * Списки способов всех стран, где заказ оформляется на сайте, и список без
 * страны — для оформления и кнопки «Оплатить». Запросы идут разом и под той
 * же минутной памятью, поэтому страница ждёт не дольше одного списка.
 */
export async function getCountryProviders(): Promise<CountryProviders> {
  const codes = COUNTRIES.map((c) => c.code).filter(servedOnline)
  const [rest, ...lists] = await Promise.all([getPaymentProviders(), ...codes.map((c) => getPaymentProviders(c))])
  return { byCountry: Object.fromEntries(codes.map((c, i) => [c, lists[i]])), rest }
}

/* ─── Варианты оплаты: в рублях, в долларах, в евро (пачка 11) ──────────────

   `GET /payments/options?country=XX` (договор — 11-vybor-oplaty.md): чем
   платить, выбирает покупательница — картой российского банка в рублях или
   иностранной картой в долларах или евро; иностранные варианты админка
   присылает, только когда они включены и курс известен (lib/pay-options).
   Память та же, что у списков способов: минута на страну, одно обновление на
   страну, при сбое — прежний ответ. Ручки нет (404: админка старее пачки 11)
   — пустой список, и он тоже запоминается на минуту: витрина выглядит, как
   раньше, и не спрашивает админку о том, чего та не умеет, на каждой отрисовке. */

const OPTIONS_MEMO = Symbol.for('glass.payment-options')

function optionsMemo(): RefreshCache<PayOption[]> {
  const g = globalThis as { [OPTIONS_MEMO]?: RefreshCache<PayOption[]> }
  return (g[OPTIONS_MEMO] ??= new RefreshCache<PayOption[]>(TTL_MS, RETRY_MS, Date.now, (key, ageMs) =>
    console.warn(
      `[admik] /payments/options${key ? `?country=${key}` : ''}: варианты не обновились — отдаём прежние (${Math.round(ageMs / 1000)} с), повтор через ${RETRY_MS / 1000} с`,
    ),
  ))
}

/** Ответ админки → варианты; 404 — вариантов нет (пусто, запоминается); сбой и мусор — `undefined`. */
async function fetchOptions(code: string | undefined): Promise<PayOption[] | undefined> {
  const res = await admik<unknown>(`/payments/options${code ? `?country=${code}` : ''}`, { timeoutMs: TIMEOUT_MS })
  if (!res.ok) return res.status === 404 ? [] : undefined
  return parseOptions(res.data, isProviderCode) ?? undefined
}

/** Варианты оплаты для покупательницы из `country`; неизвестны — пусто (витрина как раньше). */
export const getPaymentOptions = cache(async (country?: string): Promise<PayOption[]> => {
  const code = paymentCountry(country)
  return (await optionsMemo().load(code ?? '', () => fetchOptions(code))) ?? []
})

/** Варианты всех стран оформления на сайте и без страны — для оформления и «Оплатить заново». */
export async function getCountryOptions(): Promise<CountryOptions> {
  const codes = COUNTRIES.map((c) => c.code).filter(servedOnline)
  const [rest, ...lists] = await Promise.all([getPaymentOptions(), ...codes.map((c) => getPaymentOptions(c))])
  return { byCountry: Object.fromEntries(codes.map((c, i) => [c, lists[i]])), rest }
}
