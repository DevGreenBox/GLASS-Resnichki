'use client'

import { useEffect, useState } from 'react'
import { CONTENT } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import { orderToken } from '@/lib/orders-store'
import { NO_PROVIDERS, isPayable, type OrderState, type PaymentProviders } from '@/lib/checkout'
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
 * Заказ «при получении» здесь ничего не показывает: платить онлайн нечего.
 */
export function DonePayment({
  lang,
  number,
  providers = NO_PROVIDERS,
}: {
  lang: Locale
  number: string
  /** Способы онлайн-оплаты магазина — для выбора у кнопки «Оплатить». */
  providers?: PaymentProviders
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

  const waiting =
    order !== null &&
    (order.paymentStatus === 'authorized' || order.paymentStatus === 'pending') &&
    polls < POLLS
  useEffect(() => {
    if (!waiting) return
    const id = setTimeout(() => setPolls((n) => n + 1), POLL_MS)
    return () => clearTimeout(id)
  }, [waiting, polls])

  if (!order || (order.paymentMethod !== 'card' && order.paymentMethod !== 'sbp')) return null

  let text: string
  if (order.paymentStatus === 'paid') text = p.paid
  else if (order.paymentStatus === 'failed') text = p.failed
  else if (waiting) text = p.pending
  else text = p.pendingLong

  return (
    <div className="mt-8 max-w-xl">
      {/* Вслух — только итог оплаты: он меняется сам, пока страница опрашивает
          заказ. Выбор способа и кнопка в живую область не входят, иначе
          диктор зачитывал бы всю радиогруппу при каждом её появлении. */}
      <p className={order.paymentStatus === 'paid' ? 't-h3' : 't-lead'} aria-live="polite">
        {text}
      </p>
      {isPayable(order) && !waiting ? (
        <PayButton
          lang={lang}
          number={number}
          providers={providers}
          current={order.paymentProvider ?? null}
          onConflict={() => {
            setPolls(0)
            setReload((n) => n + 1)
          }}
        />
      ) : null}
    </div>
  )
}
