'use client'

import { useId, useState } from 'react'
import { CONTENT, type Seller } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import { orderToken } from '@/lib/orders-store'
import { NO_PROVIDERS, canChooseProvider, type PaymentProviders } from '@/lib/checkout'
import { payFailure, payStartProvider, paymentUrl, waitFor } from '@/lib/checkout-pay'
import { usePageRestore } from '@/lib/page-restore'
import { PaymentChoice } from '@/components/site/PaymentChoice'
import { SellerContacts } from '@/components/site/SellerContacts'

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
 * оплачивать (`current`), иначе способ магазина по умолчанию. Банк только что
 * отказал (`refused`) — отмечен другой способ, если он есть: тем же,
 * скорее всего, откажут снова (lib/checkout-pay, `payStartProvider`). Способ
 * один или список неизвестен — выбора нет, кнопка прежняя, и способ решает
 * админка.
 *
 * Тем же способом, без выбора (`lock`), — когда заказ уже начинали
 * оплачивать и банк не отказал (lib/checkout-pay, `payLock`): прежняя ссылка
 * ещё может быть оплачена. Проп родитель пересчитывает по свежему заказу, и
 * закрепление следует за ним. И так же — когда админка отказала в смене
 * способа, пока эта ссылка жива (`busy`): тогда под кнопкой «сменить способ
 * можно через N мин, если уже оплатили — не платите повторно», а кнопка
 * открывает ту же ссылку. Другой способ в этот момент не предлагаем — вторая
 * оплата стала бы двойной (аудит B-06). Закреплён способ, а админка всё равно
 * ответила 409 без срока — «оплата уже идёт», а не «обновите страницу».
 *
 * 409 без срока по заказу с Продамусом — по его ссылке пришли деньги, но
 * заказу не засчитаны, и оплату сверяет магазин вручную (docs/21 §4). Ждать
 * тут нечего и платить снова нельзя: кнопки и выбора больше нет, под их
 * местом — «оплата проверяется, не платите повторно» и контакты магазина
 * (`contacts`), а родитель перечитывает заказ (`onReview`) — без нового
 * ожидания банка, которое спрятало бы этот ответ: окажется оплачен — кнопка
 * уйдёт вместе с поводом.
 *
 * Своё сообщение кнопка показывает вместо тревоги родителя, а не рядом с
 * ней: о нём она говорит через `onError`, и «Оплата не прошла — попробуйте
 * ещё раз» над кнопкой не спорит с «сменить способ можно через N мин» под ней.
 *
 * Ссылку открываем, только если она `https:` (`paymentUrl`): иначе «не
 * удалось открыть оплату». Возврат из банка кнопкой «Назад» достаёт страницу
 * из bfcache с кнопкой «Открываем оплату…» — её сбрасывает `usePageRestore`.
 *
 * Страна (`country`) — та, по которой родитель взял `providers` (lib/checkout-pay,
 * `providersFor`): с ней же уходит запрос ссылки, иначе админка проверит
 * способ по правилу «остальных стран» и откажет в способе из списка страны.
 *
 * `amount` — сумма списания в рублях; родитель передаёт её, когда цены на
 * витрине в другой валюте: кнопка называет то, что спишет банк (аудит B-03).
 */
export function PayButton({
  lang,
  number,
  onConflict,
  onReview,
  ghost = false,
  providers = NO_PROVIDERS,
  current = null,
  lock = false,
  label,
  amount,
  country,
  refused = false,
  contacts,
  onError,
}: {
  lang: Locale
  number: string
  onConflict?: () => void
  /** Оплату сверяет магазин: перечитать заказ, не начиная ожидание банка заново. */
  onReview?: () => void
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
  /** Сумма списания — к подписи кнопки: «Оплатить заказ · 1 511 ₽». */
  amount?: string
  /** Банк только что отказал: отметить другой способ, если он есть. */
  refused?: boolean
  /** Телефон и почта магазина — для «оплата проверяется, свяжитесь с магазином». */
  contacts?: Pick<Seller, 'phone' | 'email'>
  /** Своё сообщение у кнопки появилось или ушло — родитель уберёт свою тревогу. */
  onError?: (shown: boolean) => void
}) {
  const p = CONTENT[lang].checkout.pay
  // Прежний способ — если магазин его ещё предлагает: иначе закреплять нечего.
  const previous = current && providers.providers.includes(current) ? current : null
  /** Админка отказала в смене способа (`busy`) — закрепляем, пока страница жива. */
  const [held, setHeld] = useState(false)
  const locked = (lock || held) && previous !== null
  const choose = canChooseProvider(providers) && !locked
  const [picked, setProvider] = useState(() => payStartProvider(providers, current, refused))
  const provider = locked && previous ? previous : picked
  const group = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Оплату сверяет магазин (409 без срока по Продамусу): платить снова нельзя. */
  const [review, setReview] = useState(false)

  /** Сообщение у кнопки — и знак родителю, что его тревога больше не главная. */
  function say(text: string | null) {
    setError(text)
    onError?.(text !== null)
  }

  // «Назад» из банка: страница разморожена с занятой кнопкой — освобождаем.
  usePageRestore(() => setBusy(false))

  async function pay() {
    const token = orderToken(number)
    if (!token) {
      say(p.errPay)
      return
    }
    setBusy(true)
    say(null)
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
      const url = paymentUrl((payload as { data?: { paymentUrl?: unknown } } | null)?.data?.paymentUrl)
      if (res.ok && url) {
        // Кнопку не разблокируем: страница уходит в банк. Вернётся кнопкой
        // «Назад» — `usePageRestore` выше. `assign`, а не запись в `href`: то
        // же для браузера, но React Compiler запись в `window` не любит.
        window.location.assign(url)
        return
      }
      const fail = payFailure(res.status, payload, choose, locked, current)
      if (fail.kind === 'busy') {
        // Ссылка Продамуса жива: выбор прячем, и кнопкой откроется та же
        // ссылка прежним способом. Заказ не перечитываем: он не изменился, а
        // перечитывание спрятало бы это объяснение.
        setHeld(true)
        say(p.errBusy.replace('{min}', String(fail.minutes)))
      } else if (fail.kind === 'review') {
        // Деньги пришли, но не засчитаны — сверяет магазин. Кнопку и выбор
        // убираем, заказ перечитываем: окажется оплачен — блок уйдёт целиком.
        setReview(true)
        say(p.errReview)
        onReview?.()
      } else if (fail.kind === 'conflict' || fail.kind === 'progress') {
        say(fail.kind === 'progress' ? p.errProgress : p.errConflict)
        // Родитель перечитает заказ и снова будет ждать банк.
        onConflict?.()
      } else if (fail.kind === 'method') {
        // Выбранным способом ссылку не выдали, а другой рядом — назовём его,
        // а не отправим писать в магазин.
        say(p.errMethod)
      } else if (fail.kind === 'rate') {
        // Лимит запросов (429): не «не удалось», а когда повторить (аудит D-02).
        const c = CONTENT[lang].checkout
        say(c.errRate.replace('{wait}', waitFor(fail.seconds, c.wait)))
      } else {
        say(p.errPay)
      }
    } catch {
      say(p.errPay)
    }
    setBusy(false)
  }

  if (review) {
    return (
      <div className="mt-6 max-w-xl">
        <p className="t-label" role="alert">
          {error}
        </p>
        {contacts ? <SellerContacts lang={lang} contacts={contacts} className="mt-4" /> : null}
      </div>
    )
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
              say(null)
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
        {busy ? p.paying : amount ? `${label ?? p.pay} · ${amount}` : (label ?? p.pay)}
      </button>
      {error ? (
        <p className="t-label mt-3 max-w-xl" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}
