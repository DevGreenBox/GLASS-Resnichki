'use client'

import { useState } from 'react'
import { CONTENT } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import { orderToken } from '@/lib/orders-store'
import { isApiError } from '@/lib/checkout'

/**
 * «Оплатить заказ» — новая попытка онлайн-оплаты.
 *
 * Покупатель закрыл форму банка, карту отклонили или ссылка не пришла при
 * оформлении: заказ сохранён и ждёт денег. Без этой кнопки оплатить его с
 * сайта было нельзя — оставалось писать в магазин.
 *
 * Ссылку выдаёт админка: живую прежнюю отдаёт повторно, иначе создаёт новый
 * платёж, а уже оплаченный заказ отклоняет (`conflict`) — тогда родитель
 * перечитывает заказ, и кнопка пропадает вместе с поводом для неё.
 */
export function PayButton({
  lang,
  number,
  onConflict,
  ghost = false,
}: {
  lang: Locale
  number: string
  onConflict?: () => void
  ghost?: boolean
}) {
  const p = CONTENT[lang].checkout.pay
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function pay() {
    const token = orderToken(number)
    if (!token) {
      setError(p.errPay)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(number)}/pay`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-order-token': token },
        body: JSON.stringify({ lang }),
      })
      const payload: unknown = await res.json().catch(() => null)
      const url = (payload as { data?: { paymentUrl?: unknown } } | null)?.data?.paymentUrl
      if (res.ok && typeof url === 'string') {
        // Кнопку не разблокируем: страница уходит в банк.
        window.location.href = url
        return
      }
      if (isApiError(payload) && payload.error === 'conflict') {
        setError(p.errConflict)
        onConflict?.()
      } else {
        setError(p.errPay)
      }
    } catch {
      setError(p.errPay)
    }
    setBusy(false)
  }

  return (
    <div className="mt-6">
      <button
        type="button"
        className={`btn btn-wide${ghost ? ' btn-ghost' : ''}`}
        disabled={busy}
        aria-busy={busy}
        onClick={pay}
      >
        {busy ? p.paying : p.pay}
      </button>
      {error ? (
        <p className="t-label mt-3 max-w-xl" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}
