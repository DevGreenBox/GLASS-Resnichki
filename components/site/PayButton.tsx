'use client'

import { useId, useState } from 'react'
import { CONTENT } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import { orderToken } from '@/lib/orders-store'
import { NO_PROVIDERS, canChooseProvider, isApiError, type PaymentProviders } from '@/lib/checkout'
import { PaymentChoice } from '@/components/site/PaymentChoice'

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
 *
 * Способ оплаты. Когда магазин предлагает несколько (`providers` приходит со
 * страницы), над кнопкой выбор: карту отклонили в одном банке — платят другим
 * способом, не оформляя заказ заново. Отмечен тот, которым заказ уже начинали
 * оплачивать (`current`), иначе способ магазина по умолчанию. Способ один или
 * список неизвестен — выбора нет, кнопка прежняя, и способ решает админка.
 */
export function PayButton({
  lang,
  number,
  onConflict,
  ghost = false,
  providers = NO_PROVIDERS,
  current = null,
}: {
  lang: Locale
  number: string
  onConflict?: () => void
  ghost?: boolean
  providers?: PaymentProviders
  /** Кем заказ начинали оплачивать — `paymentProvider` заказа. */
  current?: string | null
}) {
  const p = CONTENT[lang].checkout.pay
  const choose = canChooseProvider(providers)
  const [provider, setProvider] = useState(() =>
    current && providers.providers.includes(current)
      ? current
      : (providers.default ?? providers.providers[0] ?? ''),
  )
  const group = useId()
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
        body: JSON.stringify({ lang, ...(choose && provider ? { provider } : {}) }),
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
      } else if (choose && isApiError(payload) && payload.error === 'invalid') {
        // Выбранным способом ссылку не выдали, а другой рядом — назовём его,
        // а не отправим писать в магазин.
        setError(p.errMethod)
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
      {choose ? (
        // Пока открывается оплата, способ не меняется: ссылка уже просится
        // отмеченным, и переключатель врал бы о том, куда уйдёт покупатель.
        <fieldset className="mb-6 max-w-xl" disabled={busy}>
          <legend className="t-label t-muted">{p.method}</legend>
          <PaymentChoice
            lang={lang}
            name={`pay-${group}`}
            providers={providers.providers}
            value={provider}
            onChange={(code) => {
              setProvider(code)
              setError(null)
            }}
            className="mt-3"
          />
        </fieldset>
      ) : null}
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
