'use client'

import { useEffect, useState } from 'react'
import { CONTENT } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import { orderCountry, orderToken } from '@/lib/orders-store'
import { NO_COUNTRY_PROVIDERS, isPayable, type CountryProviders, type OrderState } from '@/lib/checkout'
import { donePayView, providersFor, type PaymentFlag } from '@/lib/checkout-pay'
import { PayButton } from '@/components/site/PayButton'

/** Сколько раз перечитать заказ, пока банк не подтвердил оплату, и с каким шагом. */
const POLLS = 12
const POLL_MS = 3000

/**
 * Итог онлайн-оплаты на странице «заказ принят».
 *
 * Сюда банк возвращает покупателя после оплаты, и почти всегда — раньше, чем
 * до магазина доходит уведомление банка: в первые секунды заказ ещё «ожидает
 * оплаты». Поэтому заказ перечитывается несколько раз, и только когда банк так
 * и не подтвердил оплату, страница предлагает оплатить снова (повторная ссылка
 * безопасна: админка сверит прежний платёж с банком и не даст оплатить дважды).
 *
 * Ждём банк, только когда покупатель в банке был. Ссылку на оплату админка
 * не выдала (признак `payment=error` от оформления или у заказа нет способа
 * оплаты) — сразу «не удалось открыть оплату» и повтор, без «ждём
 * подтверждения от банка» (аудит B-04). Правило — lib/checkout-pay.
 *
 * Способы у кнопки — страны, с которой заказ оформлен (браузер помнит её
 * рядом с ключом). Онлайн-оплаты у этой страны нет — ни повтора, ни «не
 * удалось открыть»: «заказ сохранён, магазин свяжется с вами».
 *
 * Заказ «при получении» здесь ничего не показывает: платить онлайн нечего.
 */
export function DonePayment({
  lang,
  number,
  providers = NO_COUNTRY_PROVIDERS,
  flag = null,
}: {
  lang: Locale
  number: string
  /** Способы онлайн-оплаты магазина по странам — для выбора у кнопки «Оплатить». */
  providers?: CountryProviders
  /** Признак `payment=` в адресе: `error` — оформление не получило ссылку. */
  flag?: PaymentFlag
}) {
  const p = CONTENT[lang].checkout.pay
  const [order, setOrder] = useState<OrderState | null>(null)
  const [polls, setPolls] = useState(0)
  /** Перечитать заказ вне очереди опроса: банк сказал «уже оплачен». */
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const token = orderToken(number)
    if (!token) return
    const ctrl = new AbortController()
    fetch(`/api/orders/${encodeURIComponent(number)}`, {
      headers: { 'x-order-token': token },
      signal: ctrl.signal,
    })
      .then(async (res) => {
        if (!res.ok) return
        const payload = (await res.json().catch(() => null)) as { data?: OrderState } | null
        if (payload?.data) setOrder(payload.data)
      })
      // Сбой сети молча пропускаем: блок про оплату просто не появится, а на
      // странице остаётся кнопка «Статус заказа» с полноценной обработкой ошибок.
      .catch(() => {})
    return () => ctrl.abort()
  }, [number, polls, reload])

  // Страну читаем, когда заказ уже загружен: это происходит только в
  // браузере, и разметка сервера с первой отрисовкой не разойдётся.
  const pay = order ? providersFor(providers, orderCountry(number)) : null
  const view = order
    ? donePayView({
        paymentStatus: order.paymentStatus,
        paymentProvider: order.paymentProvider,
        flag,
        polls,
        max: POLLS,
        none: pay?.providers.none,
      })
    : null
  const waiting = view?.poll ?? false
  useEffect(() => {
    if (!waiting) return
    const id = setTimeout(() => setPolls((n) => n + 1), POLL_MS)
    return () => clearTimeout(id)
  }, [waiting, polls])

  if (!order || !view || (order.paymentMethod !== 'card' && order.paymentMethod !== 'sbp')) return null

  return (
    <div className="mt-8 max-w-xl">
      {/* Вслух — только итог оплаты: он меняется сам, пока страница опрашивает
          заказ. Выбор способа и кнопка в живую область не входят, иначе
          диктор зачитывал бы всю радиогруппу при каждом её появлении. */}
      <p className={view.text === 'paid' ? 't-h3' : 't-lead'} aria-live="polite">
        {p[view.text]}
      </p>
      {isPayable(order) && !waiting && pay && !pay.providers.none ? (
        <PayButton
          lang={lang}
          number={number}
          providers={pay.providers}
          country={pay.country}
          current={order.paymentProvider ?? null}
          label={view.text === 'notOpened' ? CONTENT[lang].checkout.status.retry : undefined}
          onConflict={() => {
            setPolls(0)
            setReload((n) => n + 1)
          }}
        />
      ) : null}
    </div>
  )
}
