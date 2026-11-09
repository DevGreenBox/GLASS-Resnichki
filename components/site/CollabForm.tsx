'use client'

import { useId, useState } from 'react'
import { CONTENT, SOCIAL } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import { rateWait, waitFor } from '@/lib/checkout-pay'
import { COLLAB_UI, INSTAGRAM_HANDLE } from '@/lib/collab'

/**
 * Форма заявки на странице «Сотрудничество».
 *
 * Ни одно состояние не врёт: отправлено, ник не по правилам, «приём заявок
 * не подключён» (501 от ручки, когда не задан `COLLAB_URL`), «слишком много
 * попыток, повторите через N» (429), «заявка не отправилась» — админка не
 * ответила или отказала (раньше и это было «не подключён», аудит E-09) — и
 * отправка. Показывать «спасибо, мы получили» там, где заявка никуда не
 * ушла, нельзя — человек будет неделю ждать ответа.
 *
 * `noValidate` — по той же причине, что и у подписки в футере: браузер
 * перехватывал бы отправку раньше формы и рисовал свою жёлтую подсказку
 * чужими словами, а наше состояние ошибки не срабатывало бы никогда.
 *
 * Обязательное поле здесь одно. Три остальных не проверяются вообще: заявка
 * с одним ником полезнее, чем незаполненная форма, брошенная на четвёртом
 * поле, — ответить по нику всё равно можно.
 */
type State = 'idle' | 'sending' | 'ok' | 'bad' | 'off' | 'rate' | 'fail'

/**
 * Поле без собственного состояния: значение читается из FormData при
 * отправке. Держать три `useState` ради необязательных полей незачем —
 * ни подсказок, ни проверок по ходу набора у них нет.
 */
function Field({
  name,
  label,
  hint,
  autoComplete,
  textarea = false,
}: {
  name: string
  label: string
  hint?: string
  autoComplete?: string
  textarea?: boolean
}) {
  const id = useId()
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="t-label t-muted block">
        {label}
      </label>
      {textarea ? (
        <textarea id={id} name={name} rows={4} className="inp t-nav mt-1" />
      ) : (
        <input id={id} name={name} type="text" autoComplete={autoComplete} className="inp t-nav mt-1" />
      )}
      {hint ? <p className="t-label t-muted pt-2">{hint}</p> : null}
    </div>
  )
}

export function CollabForm({ lang }: { lang: Locale }) {
  const t = COLLAB_UI[lang]
  const handleId = useId()
  const [handle, setHandle] = useState('')
  const [state, setState] = useState<State>('idle')
  /** Для `rate`: через сколько секунд можно повторить. */
  const [wait, setWait] = useState(0)

  const message =
    state === 'ok'
      ? t.ok
      : state === 'off'
        ? t.off
        : state === 'bad'
          ? t.bad
          : state === 'rate'
            ? t.rate.replace('{wait}', waitFor(wait, t.wait))
            : state === 'fail'
              ? t.fail
              : ''
  const sending = state === 'sending'

  return (
    <form
      noValidate
      className="mt-10 flex flex-col gap-6"
      onSubmit={async (e) => {
        e.preventDefault()
        const form = e.currentTarget
        // «@» снимаем молча: его дописывают по привычке, и отказывать
        // из-за лишнего знака — придирка, а не проверка.
        const clean = handle.trim().replace(/^@+/, '')
        if (!INSTAGRAM_HANDLE.test(clean)) {
          setState('bad')
          return
        }
        setState('sending')
        const data = new FormData(form)
        try {
          const res = await fetch('/api/collab', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              instagram: clean,
              name: data.get('name'),
              contact: data.get('contact'),
              message: data.get('message'),
            }),
          })
          const payload: unknown = await res.json().catch(() => null)
          const code = (payload as { error?: unknown } | null)?.error
          if (res.ok) {
            setState('ok')
            form.reset()
            setHandle('')
          } else if (res.status === 501 || code === 'not-configured') setState('off')
          else if (code === 'bad-handle') setState('bad')
          else if (code === 'rate') {
            setWait(rateWait(payload))
            setState('rate')
          } else setState('fail')
        } catch {
          // Сеть оборвалась — заявка не ушла, но приём подключён.
          setState('fail')
        }
      }}
    >
      {/* «@» нарисован рамкой слева, а не подставлен в значение: в поле
          остаётся ровно то, что уйдёт на сервер, и ник не разъезжается с
          тем, что видит человек. */}
      <div className="min-w-0">
        <label htmlFor={handleId} className="t-label t-muted block">
          {t.instagram}
        </label>
        <div className="mt-1 flex items-stretch border border-[var(--color-rule)] focus-within:border-[var(--color-ink)]">
          <span
            aria-hidden="true"
            className="grid place-items-center border-e border-[var(--color-rule)] px-3 text-[var(--color-muted)]"
          >
            @
          </span>
          {/* Автозамена и заглавная буква отключены: телефон исправлял ник
              в слово и дописывал заглавную, после чего заявка не проходила
              проверку, а человек не понимал почему. */}
          <input
            id={handleId}
            name="instagram"
            value={handle}
            onChange={(e) => {
              setHandle(e.target.value)
              setState('idle')
            }}
            inputMode="text"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="glass.eyelashes"
            aria-invalid={state === 'bad'}
            aria-describedby={`${handleId}-hint`}
            className="t-nav min-w-0 flex-1 bg-transparent px-3 py-3 placeholder:text-[var(--color-muted)] focus:outline-none"
          />
        </div>
        <p id={`${handleId}-hint`} className="t-label t-muted pt-2">
          {t.instagramHint}
        </p>
      </div>

      <Field name="name" label={t.name} autoComplete="name" />
      <Field name="contact" label={t.contact} hint={t.contactHint} />
      <Field name="message" label={t.message} hint={t.messageHint} textarea />

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pt-2">
        <button type="submit" className="btn btn-wide px-8" disabled={sending}>
          {sending ? t.sending : t.submit}
        </button>
        {/* Ответ объявляется вслух: на монохромной витрине смена состояния
            формы иначе остаётся незамеченной. */}
        <p
          className={`t-label min-h-[1.4em] ${state === 'ok' ? 'text-[var(--color-ink)]' : 't-muted'}`}
          aria-live="polite"
        >
          {message}
        </p>
      </div>
      {/* Заявка не ушла: текст зовёт в Instagram — ссылка рядом, а не «найдите сами». */}
      {state === 'off' || state === 'fail' ? (
        <a href={SOCIAL[0].href} target="_blank" rel="noopener noreferrer" className="lnk tap t-label self-start">
          {SOCIAL[0].name}
        </a>
      ) : null}
      {/* Куда попадут контакты — на виду; в новой вкладке: набранное живёт в памяти страницы. */}
      <a href={`/${lang}/info/privacy`} target="_blank" rel="noopener noreferrer" className="lnk tap t-label t-muted self-start">
        {CONTENT[lang].footer.privacy}
      </a>
    </form>
  )
}
