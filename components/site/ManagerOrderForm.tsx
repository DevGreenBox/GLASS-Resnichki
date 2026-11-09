'use client'

import { useEffect, useRef, useState } from 'react'
import type { ShopContacts } from '@/lib/content'
import { CONTENT } from '@/lib/content'
import { OTHER_COUNTRY, type Locale } from '@/lib/i18n'
import {
  MANAGER_ORDER_UI,
  SENT_STORAGE_KEY,
  managerInput,
  managerNotice,
  parseManagerOrder,
  sendManagerOrder,
  sentKey,
  sentRecently,
  type ManagerField,
  type ManagerLine,
  type ManagerResult,
} from '@/lib/manager-order'
import { SellerContacts } from '@/components/site/SellerContacts'

/**
 * Заказ через менеджера на оформлении (пачка 10г, Т8, №5): заявка с корзиной
 * уходит в админку (`/api/manager-order` → `POST /leads`, `kind:
 * "manager_order"`, docs/21 §6), а не только письмом. Там, где на сайте нет
 * онлайн-оплаты и доставки СДЭК (ОАЭ, Европа, Турция, UZ/AZ/TJ, «Другая
 * страна»), — вместо формы адреса и оплаты; в России и ЕАЭС — по явному
 * выбору («Нет карты российского банка?», Т2).
 *
 * Блок стоит внутри формы оформления, а вложенных форм в HTML нет: поэтому
 * здесь не `<form>`, а группа полей; кнопка — `type="button"`, Enter в
 * однострочном поле отправляет заявку сам (и гасит неявную отправку заказа).
 *
 * Имя, телефон и почта — общие с формой заказа: переключилась на менеджера —
 * набранное не пропало.
 *
 * Ни одно состояние не врёт: «Заявка принята» — только после ответа админки;
 * не ушла — так и сказано, и тогда же письмо с корзиной (`mailHref`) —
 * запасной путь. Контакты магазина (WhatsApp, Instagram из настроек,
 * телефон, почта) видны всегда.
 */
export function ManagerOrderForm({
  lang,
  country,
  countryLabel,
  subject,
  chosen,
  onBack,
  lines,
  contacts,
  mailHref,
  name,
  setName,
  phone,
  setPhone,
  email,
  setEmail,
  promo,
  onAccepted,
}: {
  lang: Locale
  /** Код страны доставки, `OTHER` — «Другая страна». */
  country: string
  /** Страна после предлога: «в ОАЭ», «в другую страну». */
  countryLabel: string
  /** Тема письма и готовый текст WhatsApp: «Заказ GLASS: ОАЭ». */
  subject: string
  /** Явный выбор в стране, где заказ на сайте есть: свой заголовок и «Вернуться». */
  chosen: boolean
  onBack?: () => void
  /** Прочитанные строки корзины — состав заявки. */
  lines: readonly ManagerLine[]
  contacts: ShopContacts
  /** Письмо менеджеру с корзиной — показывается, когда заявка не ушла. */
  mailHref: string | null
  name: string
  setName: (v: string) => void
  phone: string
  setPhone: (v: string) => void
  email: string
  setEmail: (v: string) => void
  /** Применённый на оформлении промокод — менеджеру в комментарий заявки. */
  promo?: string
  /** Админка подтвердила приём заявки. Только тогда: при `unsure` заявка могла и не дойти. */
  onAccepted?: () => void
}) {
  const t = MANAGER_ORDER_UI[lang]
  const c = CONTENT[lang].checkout
  const other = country === OTHER_COUNTRY
  const [countryName, setCountryName] = useState('')
  const [messenger, setMessenger] = useState('')
  const [comment, setComment] = useState('')
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<ManagerResult | null>(null)
  /** Поле, которое не прошло проверку (в браузере или в ручке). */
  const [bad, setBad] = useState<ManagerField | null>(null)
  const inflight = useRef<AbortController | null>(null)
  // Та же корзина уже уходила заявкой (М-6): после перезагрузки — «уже
  // отправили», а не пустая форма и вторая такая же заявка. Блок рисуется
  // только в браузере (оформление ждёт чтения хранилища), localStorage здесь есть.
  const key = sentKey(country, lines)
  const [sentBefore, setSentBefore] = useState<string | null>(() => {
    try {
      return sentRecently(window.localStorage.getItem(SENT_STORAGE_KEY), key, Date.now()) ? key : null
    } catch {
      return null
    }
  })
  /** «Заявка принята» — в фокус: кнопка, на которой он был, исчезает вместе с формой. */
  const okRef = useRef<HTMLParagraphElement | null>(null)
  useEffect(() => {
    if (result?.ok) okRef.current?.focus()
  }, [result])
  /*
    Ушла с этой формы, пока заявка летит («Вернуться», другая страница): показать
    ответ уже негде, и судьба заявки для неё та же, что при `unsure`. Без отмены
    `onAccepted` стёр бы поля заказа, которые она в этот момент заполняет.
  */
  useEffect(() => () => inflight.current?.abort(), [])

  async function send() {
    if (sending) return
    const input = managerInput({ country, countryName, name, phone, email, messenger, comment, lines, promo, lang })
    const parsed = parseManagerOrder(input)
    if (!parsed.ok) {
      setBad(parsed.field)
      setResult(null)
      focusField(parsed.field)
      return
    }
    setBad(null)
    setResult(null)
    setSending(true)
    inflight.current?.abort()
    const ctrl = new AbortController()
    inflight.current = ctrl
    const res = await sendManagerOrder(input, ctrl.signal)
    if (ctrl.signal.aborted) return
    setSending(false)
    setResult(res)
    if (res.ok) {
      try {
        window.localStorage.setItem(SENT_STORAGE_KEY, JSON.stringify({ key, at: Date.now() }))
      } catch {
        // Хранилище недоступно — «уже отправили» после перезагрузки не будет, и только.
      }
      onAccepted?.()
    }
    if (!res.ok && res.code === 'invalid' && res.field) {
      setBad(res.field)
      focusField(res.field)
    }
  }

  // Явный выбор менеджера в стране, где заказ на сайте есть: назад к заказу — и
  // из формы, и после отправленной заявки. Раньше после «уже отправили» выхода
  // обратно не было: заказать на сайте можно было, только перезагрузив страницу.
  const back =
    chosen && onBack ? (
      <div className="mt-8">
        <button type="button" className="lnk tap t-label" onClick={onBack}>
          {t.back}
        </button>
      </div>
    ) : null

  // Та же корзина уже ушла заявкой — не форма, а «уже отправили»; отправить
  // ещё раз можно явно: первая могла потеряться.
  if (!result && sentBefore === key) {
    return (
      <div className="mt-8 max-w-xl">
        <p className="t-h3" role="status">
          {t.sentBefore}
        </p>
        <p className="t-label t-muted mt-6">{t.okDirect}</p>
        <SellerContacts lang={lang} contacts={contacts} subject={subject} className="mt-4" />
        <button type="button" className="lnk tap t-label mt-8 inline-block" onClick={() => setSentBefore(null)}>
          {t.again}
        </button>
        {back}
      </div>
    )
  }

  // Заявка принята — формы больше нет: повторная отправка дала бы менеджеру
  // вторую такую же заявку.
  if (result?.ok) {
    return (
      <div className="mt-8 max-w-xl">
        <p ref={okRef} className="t-h3" role="status" tabIndex={-1}>
          {t.ok}
        </p>
        <p className="t-label t-muted mt-6">{t.okDirect}</p>
        <SellerContacts lang={lang} contacts={contacts} subject={subject} className="mt-4" />
        {back}
      </div>
    )
  }

  // Ни одного способа связи — подпись под телефоном, первым из трёх.
  const err = (f: ManagerField): string => {
    if (!bad) return ''
    if (bad === f) return t.bad[f]
    return f === 'phone' && bad === 'contact' ? t.bad.contact : ''
  }
  const onEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    void send()
  }
  const notice = result ? managerNotice(result, t) : bad === 'items' ? t.bad.items : ''
  // Заявка не ушла и сейчас не уйдёт — письмо с корзиной (и при 429: общий
  // потолок заявок может держать минуту).
  // 422 админки без поля (М-5) — тоже: покупательнице нечего исправить.
  const failed =
    result !== null &&
    !result.ok &&
    (result.code === 'upstream' ||
      result.code === 'not-configured' ||
      result.code === 'rate' ||
      (result.code === 'invalid' && !result.field))

  return (
    <div className="mt-8 max-w-xl" role="group" aria-labelledby="mo-title">
      <p id="mo-title" className="t-lead" tabIndex={-1}>
        {chosen ? t.chosenTitle : t.title.replace('{country}', countryLabel)}
      </p>
      <p className="t-label t-muted mt-3">{chosen ? t.chosenLead : t.lead}</p>

      <div className="mt-6 grid gap-6 sm:grid-cols-2">
        {other ? (
          <div className="sm:col-span-2">
            <MField
              id="mo-country"
              label={t.country}
              hint={t.countryHint}
              value={countryName}
              onChange={setCountryName}
              onKeyDown={onEnter}
              error={err('country')}
              autoComplete="country-name"
            />
          </div>
        ) : null}
        <MField id="mo-name" label={t.name} value={name} onChange={setName} onKeyDown={onEnter} error={err('name')} autoComplete="name" />
        <MField
          id="mo-phone"
          label={t.phone}
          value={phone}
          onChange={setPhone}
          onKeyDown={onEnter}
          error={err('phone')}
          type="tel"
          autoComplete="tel"
        />
        <MField
          id="mo-email"
          label={t.email}
          value={email}
          onChange={setEmail}
          onKeyDown={onEnter}
          error={err('email')}
          type="email"
          autoComplete="email"
        />
        <MField
          id="mo-messenger"
          label={t.messenger}
          hint={t.messengerHint}
          value={messenger}
          onChange={setMessenger}
          onKeyDown={onEnter}
        />
        <p className="t-label t-muted sm:col-span-2">{t.contactRule}</p>
        <div className="sm:col-span-2">
          <MField id="mo-comment" label={t.comment} hint={t.commentHint} value={comment} onChange={setComment} textarea />
        </div>
      </div>

      <button type="button" className="btn mt-8" disabled={sending} onClick={() => void send()}>
        {sending ? t.sending : t.submit}
      </button>
      <p
        className="t-label pt-3"
        style={notice && !result?.ok ? { color: 'var(--color-sale)' } : undefined}
        aria-live="polite"
      >
        {notice}
      </p>
      {/* Куда попадут контакты — на виду; в новой вкладке: набранное живёт в памяти страницы. */}
      <a
        href={`/${lang}/info/privacy`}
        target="_blank"
        rel="noopener noreferrer"
        className="lnk tap t-label t-muted mt-2 inline-block"
      >
        {CONTENT[lang].footer.privacy}
      </a>
      {failed && mailHref ? (
        <div className="mt-4">
          <a href={mailHref} className="btn btn-ghost">
            {c.manual.write}
          </a>
          <p className="t-label t-muted pt-3">{c.manual.writeNote}</p>
        </div>
      ) : null}

      <p className="t-label t-muted mt-8">{t.direct}</p>
      <SellerContacts lang={lang} contacts={contacts} subject={subject} className="mt-4" />

      {back}
    </div>
  )
}

/** Первое поле с ошибкой — в фокус; «нет способа связи» — телефон. */
function focusField(field: ManagerField) {
  const id = field === 'contact' ? 'mo-phone' : field === 'items' ? null : `mo-${field}`
  if (id) document.getElementById(id)?.focus()
}

function MField({
  id,
  label,
  hint,
  error,
  value,
  onChange,
  onKeyDown,
  type = 'text',
  autoComplete,
  textarea = false,
}: {
  id: string
  label: string
  hint?: string
  error?: string
  value: string
  onChange: (v: string) => void
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>
  type?: string
  autoComplete?: string
  textarea?: boolean
}) {
  const described = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ')
  const common = {
    id,
    value,
    'aria-invalid': Boolean(error),
    'aria-describedby': described || undefined,
    className: 'inp t-nav mt-1',
  }
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="t-label t-muted block">
        {label}
      </label>
      {textarea ? (
        <textarea {...common} onChange={(e) => onChange(e.target.value)} rows={3} />
      ) : (
        <input
          {...common}
          type={type}
          autoComplete={autoComplete}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
        />
      )}
      {hint ? (
        <p id={`${id}-hint`} className="t-label t-muted pt-2">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="t-label pt-2" style={{ color: 'var(--color-sale)' }}>
          {error}
        </p>
      ) : null}
    </div>
  )
}
