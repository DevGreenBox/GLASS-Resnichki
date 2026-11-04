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
 * КЭШ — минута на страну, метка `payments`. Ключ кэша данных Next — адрес
 * запроса вместе с `?country=`, поэтому список России покупателю из Беларуси
 * не достанется. У этого кэша две особенности, которые надо знать:
 *   • кэшируется только ответ 200. Пока админка старая (ручки списка нет) или
 *     модуль оплаты выключен, 404 повторяется на каждой отрисовке оформления —
 *     это шесть запросов на петле (пять стран и список без страны), зато
 *     выбор появится сам, как только админку обновят;
 *   • прогретый кэш держится за последний удачный список. Когда минута вышла,
 *     Next отдаёт протухшую запись и обновляет её в фоне (уже без нашего
 *     таймаута), а фоновый ответ не 200 — 404 или сбой — запись не заменяет. Поэтому способ, выключенный
 *     в админке вместе со всем модулем, и откат админки на версию без выбора
 *     витрина не увидит, пока жив кэш. Последствия закрыты в другом месте:
 *     админка откажет в способе, которого не предлагает (422), а
 *     `initPayment` не отдаст ссылку, выданную не тем способом, что выбран.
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

if (typeof window !== 'undefined') {
  throw new Error('lib/admik-payments: серверный модуль не должен попадать в браузер')
}

const TTL = 60

/** Петля админки отвечает за миллисекунды; дольше — значит, она занята или лежит. */
const TIMEOUT_MS = 2500

type AdmikProviders = { providers?: unknown; default?: unknown }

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
  const res = await admik<AdmikProviders>(`/payments/providers${code ? `?country=${code}` : ''}`, {
    revalidate: TTL,
    tags: ['payments'],
    timeoutMs: TIMEOUT_MS,
  })
  if (!res.ok || !res.data || !Array.isArray(res.data.providers)) return NO_PROVIDERS
  // Админка ответила пустым списком — онлайн-оплаты у страны нет, это ответ.
  if (!res.data.providers.length) return NO_ONLINE

  const providers = [...new Set(res.data.providers.filter(isProviderCode))]
  if (!providers.length) return NO_PROVIDERS

  const preferred = res.data.default
  return {
    providers,
    default: isProviderCode(preferred) && providers.includes(preferred) ? preferred : providers[0],
  }
})

/**
 * Списки способов всех стран, где заказ оформляется на сайте, и список без
 * страны — для оформления и кнопки «Оплатить». Запросы идут разом и под тем
 * же минутным кэшем, поэтому страница ждёт не дольше одного списка.
 */
export async function getCountryProviders(): Promise<CountryProviders> {
  const codes = COUNTRIES.map((c) => c.code).filter(servedOnline)
  const [rest, ...lists] = await Promise.all([getPaymentProviders(), ...codes.map((c) => getPaymentProviders(c))])
  return { byCountry: Object.fromEntries(codes.map((c, i) => [c, lists[i]])), rest }
}
