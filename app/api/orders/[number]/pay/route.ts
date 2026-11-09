/**
 * Ссылка на оплату заказа: `POST /api/orders/:number/pay` → `initPayment`:
 * `POST /payments/init` админки (почему не старая ручка Т-Банка — см.
 * lib/admik.ts).
 *
 * Нужна странице заказа и «заказ принят»: покупатель закрыл форму банка, карту
 * отклонили или ссылка не пришла при оформлении — заказ сохранён, и его можно
 * оплатить ещё раз. Админка сама решает, отдать ли прежнюю живую ссылку или
 * создать новый платёж, и откажет, если заказ уже оплачен.
 *
 * Вариант оплаты (пачка 11) — `option` в теле (`card_rub`, `card_usd`,
 * `card_eur`): отмеченный у кнопки, можно сменить валюту; с ним провайдера
 * решает админка.
 *
 * Способ оплаты можно сменить: `provider` в теле (`tbank`, `prodamus`) — тот,
 * что покупатель отметил у кнопки. Карту отклонили в одном банке — заказ
 * оплачивают другим способом, не оформляя заново. Без поля админка продолжит
 * тем способом, которым заказ уже начинали оплачивать.
 *
 * `country` в теле — страна заказа (из админки, иначе браузер помнит её рядом
 * с ключом заказа, lib/orders-store), та же, по которой у кнопки взят
 * список способов. Уходит в админку как есть: способ, закрытый для страны,
 * она не выдаст. Нет страны — правило «остальных стран».
 *
 * Ключ заказа — заголовком `X-Order-Token`, как у статуса заказа: в адресе он
 * осел бы в журналах и в Referer. Сумму витрина не передаёт — её считает
 * админка по заказу в базе.
 *
 * Ссылку отдаём браузеру, только если она `https:` (lib/checkout-pay,
 * `paymentUrl`): браузер сразу уводит по ней покупателя, и `javascript:` или
 * `http:` от сбойной админки стали бы чужим кодом или открытым вводом карты.
 * Иная ссылка — 502, у кнопки «не удалось открыть оплату».
 */

import { errJson, failJson, initPayment, okJson, overLimit, parseProvider, readJson } from '@/lib/admik'
import { getPaymentOptions } from '@/lib/admik-payments'
import { optionUnavailable, parseOption } from '@/lib/pay-options'
import { paymentCountry, paymentUrl } from '@/lib/checkout-pay'
import { LOCALES } from '@/lib/i18n'

export const dynamic = 'force-dynamic'

export async function POST(
  request: Request,
  ctx: { params: Promise<{ number: string }> },
): Promise<Response> {
  // Лимит по IP: каждая ссылка на оплату — запрос в банк от имени магазина.
  const over = overLimit(request, 'pay')
  if (over) return over

  const { number } = await ctx.params
  const token = request.headers.get('x-order-token')?.trim()
  // Без ключа админка всё равно ответит «не найдено» — не ходим к ней зря.
  if (!token) return errJson('not-found', 404)

  const body = (await readJson(request)) ?? {}
  const lang = LOCALES.find((l) => l === body.lang) ?? LOCALES[0]

  const country = paymentCountry(body.country)
  // Вариант оплаты (пачка 11) — тот, что отмечен у кнопки: можно сменить валюту.
  const option = body.option === undefined ? undefined : parseOption(body.option, await getPaymentOptions(country))
  const res = await initPayment(request, lang, number, token, parseProvider(body.provider), country, option, body.replaceLive === true)
  if (!res.ok) {
    // 409 у этой ручки админки — «уже оплачен», «оплата идёт» или «заказ
    // изменился», а не нехватка остатка, как у оформления. 409 со сроком
    // (`Retry-After`) — смена способа, пока жива ссылка Продамуса: это `busy`,
    // и кнопка скажет, через сколько минут можно сменить способ, а не
    // предложит другой сейчас. 422 — способ магазин не предлагает, ссылку
    // выдать не удалось или админка выдала её не тем способом: это `invalid`,
    // и кнопка, когда способов несколько, предложит выбрать другой.
    if (res.status === 409) {
      return res.retryAfter ? errJson('busy', 409, undefined, res.retryAfter) : errJson('conflict', 409)
    }
    // Вариант выключен, курса нет или заказ ниже минимума — «выберите другой
    // вариант», причина и суммы — для текста у кнопки.
    if (optionUnavailable(res)) return Response.json({ error: 'option', refusal: res.detail?.refusal }, { status: 422 })
    return failJson(res)
  }
  const url = paymentUrl(res.data?.paymentUrl)
  if (!url) {
    console.error(
      `[pay] заказ ${number}: админка ответила ${typeof res.data?.paymentUrl === 'string' ? 'ссылкой не https' : 'без ссылки на оплату'}`,
    )
    return errJson('upstream', 502)
  }
  return okJson({ paymentUrl: url })
}
