'use client'

import { useId, useState } from 'react'
import { CONTENT } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import { orderToken } from '@/lib/orders-store'
import { NO_PROVIDERS, canChooseProvider, type PaymentProviders } from '@/lib/checkout'
import { payFailure } from '@/lib/checkout-pay'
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
 *
 * Тем же способом, без выбора (`lock`), — когда покупатель вернулся со
 * страницы Продамуса: его ссылка ещё может быть оплачена. И так же — когда
 * админка отказала в смене способа, пока эта ссылка жива (`busy`): тогда под
 * кнопкой «сменить способ можно через N мин, если уже оплатили — не платите
 * повторно», а кнопка открывает ту же ссылку. Другой способ в этот момент не
 * предлагаем — вторая оплата стала бы двойной (аудит B-06).
 *
 * Страна (`country`) — та, по которой родитель взял `providers` (lib/checkout-pay,
 * `providersFor`): с ней же уходит запрос ссылки, иначе админка проверит
 * способ по правилу «остальных стран» и откажет в способе из списка страны.
 */
export function PayButton({
  lang,
  number,
  onConflict,
  ghost = false,
  providers = NO_PROVIDERS,
  current = null,
  lock = false,
  label,
  country,
}: {
  lang: Locale
  number: string
  onConflict?: () => void
  ghost?: boolean
  providers?: PaymentProviders
  /** Страна покупателя, по которой взят `providers`; нет — без страны. */
  country?: string
  /** Кем заказ начинали оплачивать — `paymentProvider` заказа. */
  current?: string | null
  /** Платить тем же способом (`current`), без выбора. */
  lock?: boolean
  /** Подпись кнопки вместо «Оплатить заказ» — например, «Попробовать ещё раз». */
  label?: string
}) {
  const p = CONTENT[lang].checkout.pay
  // Прежний способ — если магазин его ещё предлагает: иначе закреплять нечего.
  const previous = current && providers.providers.includes(current) ? current : null
  const [locked, setLocked] = useState(lock && previous !== null)
  const choose = canChooseProvider(providers) && !locked
  const [provider, setProvider] = useState(() => previous ?? providers.default ?? providers.providers[0] ?? '')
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
    // Способ уходит, когда покупатель выбирал или он закреплён: тогда витрина
    // проверит, что ссылку выдали именно им. Иначе способ решает админка.
    const send = choose || locked ? provider : ''
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(number)}/pay`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-order-token': token },
        body: JSON.stringify({ lang, ...(send ? { provider: send } : {}), ...(country ? { country } : {}) }),
      })
      const payload: unknown = await res.json().catch(() => null)
      const url = (payload as { data?: { paymentUrl?: unknown } } | null)?.data?.paymentUrl
      if (res.ok && typeof url === 'string') {
        // Кнопку не разблокируем: страница уходит в банк.
        window.location.href = url
        return
      }
      const fail = payFailure(res.status, payload, choose)
      if (fail.kind === 'busy') {
        // Ссылка Продамуса жива: выбор прячем и возвращаем прежний способ —
        // кнопкой откроется та же ссылка. Заказ не перечитываем: он не
        // изменился, а перечитывание спрятало бы это объяснение.
        if (previous) {
          setProvider(previous)
          setLocked(true)
        }
        setError(p.errBusy.replace('{min}', String(fail.minutes)))
      } else if (fail.kind === 'conflict') {
        setError(p.errConflict)
        onConflict?.()
      } else if (fail.kind === 'method') {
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
        {busy ? p.paying : (label ?? p.pay)}
      </button>
      {error ? (
        <p className="t-label mt-3 max-w-xl" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}
