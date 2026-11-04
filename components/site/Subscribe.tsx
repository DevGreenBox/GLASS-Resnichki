'use client'

import { useState } from 'react'
import { rateWait, waitFor } from '@/lib/checkout-pay'
import { CONTENT } from '@/lib/content'
import type { Locale } from '@/lib/i18n'

/**
 * Форма подписки в футере.
 *
 * Единственное место на сайте, где посетитель может оставить след, ничего
 * не купив. До этого у витрины не было ни одной формы: тот, кто пришёл
 * посмотреть и не решился, уходил насовсем.
 *
 * Ни одно состояние не врёт: отправлено, ошибка адреса, «рассылка ещё не
 * подключена» (501 — сервис не задан), «адрес уже подписан» (409), «слишком
 * много попыток, повторите через N» (429) и «не получилось отправить» —
 * админка не ответила или отказала. Раньше на любой отказ писалось «не
 * подключена» (аудит E-09). Показывать «спасибо, вы подписаны» там, где
 * адрес никуда не ушёл, нельзя.
 *
 * Адрес проверяется здесь, а не браузером. С `required` и `type="email"`
 * браузер перехватывал отправку раньше формы и показывал системную жёлтую
 * подсказку — единственный элемент на витрине, нарисованный не нами, и
 * единственное сообщение не нашими словами. Своё состояние ошибки при этом
 * не срабатывало никогда и лежало мёртвым кодом.
 *
 * Заголовок и подпись живут снаружи: в футере они стоят слева, а поле —
 * справа, и держать их в одном компоненте значило бы держать в одной колонке.
 * Имя полю даёт этот заголовок через aria-labelledby, поэтому подпись не
 * дублируется ради разметки.
 */
type State = 'idle' | 'sending' | 'ok' | 'bad' | 'off' | 'already' | 'rate' | 'fail'

/** Ответ ручки → состояние формы. */
function stateOf(res: Response, payload: unknown): State {
  if (res.ok) return 'ok'
  const code = (payload as { error?: unknown } | null)?.error
  if (res.status === 501 || code === 'not-configured') return 'off'
  if (code === 'already') return 'already'
  if (code === 'rate') return 'rate'
  if (code === 'bad-email') return 'bad'
  return 'fail'
}

export function Subscribe({ lang, labelledBy }: { lang: Locale; labelledBy: string }) {
  const t = CONTENT[lang]
  const [email, setEmail] = useState('')
  const [state, setState] = useState<State>('idle')
  /** Для `rate`: через сколько секунд можно повторить. */
  const [wait, setWait] = useState(0)

  const message =
    state === 'ok'
      ? t.footer.subscribeOk
      : state === 'off'
        ? t.footer.subscribeOff
        : state === 'bad'
          ? t.footer.subscribeBad
          : state === 'already'
            ? t.footer.subscribeAlready
            : state === 'rate'
              ? t.footer.subscribeRate.replace('{wait}', waitFor(wait, t.checkout.wait))
              : state === 'fail'
                ? t.footer.subscribeFail
                : ''

  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault()
        // Проверка нарочно грубая: точную правильность адреса знает только
        // письмо, которое по нему дойдёт. Здесь ловится опечатка, а не
        // соответствие RFC, и цена ошибки — одна лишняя строка под полем.
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
          setState('bad')
          return
        }
        setState('sending')
        try {
          const res = await fetch('/api/subscribe', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ email }),
          })
          const payload: unknown = await res.json().catch(() => null)
          const next = stateOf(res, payload)
          if (next === 'rate') setWait(rateWait(payload))
          setState(next)
          if (next === 'ok') setEmail('')
        } catch {
          // Сеть оборвалась — адрес не ушёл, но рассылка подключена.
          setState('fail')
        }
      }}
    >
      {/* Переносится только на узких экранах: кнопка с полем в одну строку
          требует 340 px, а на 390 после полей остаётся 336. На широком
          переноса быть не должно — разорванная надвое форма читается
          сломанной. */}
      <div className="flex w-full flex-wrap gap-px sm:flex-nowrap">
        <input
          id="subscribe-email"
          type="email"
          aria-labelledby={labelledBy}
          autoComplete="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value)
            setState('idle')
          }}
          placeholder="you@example.com"
          aria-invalid={state === 'bad'}
          aria-describedby={message ? 'subscribe-msg' : undefined}
          className="t-nav min-w-0 flex-1 basis-48 border border-[var(--color-rule-ink)] bg-transparent px-3 py-3 placeholder:text-[#a9a29a]"
        />
        {/* Гасится только на время отправки. Кнопка, погашенная из-за пустого
            поля, встречает человека серым прямоугольником и читается
            сломанной; пустой адрес и так не пройдёт — поле обязательное. */}
        <button type="submit" className="btn btn-wide shrink-0 px-5" disabled={state === 'sending'}>
          {t.footer.subscribeCta}
        </button>
      </div>

      {/* Ответ объявляется вслух: на монохромной витрине смена состояния
          формы иначе остаётся незамеченной. */}
      <p id="subscribe-msg" className="t-label t-muted pt-3 min-h-[1.4em]" aria-live="polite">
        {message}
      </p>
    </form>
  )
}
