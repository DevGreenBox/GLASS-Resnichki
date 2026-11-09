'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { CONTENT, type ShopContacts } from '@/lib/content'
import { formatAmount, type Locale } from '@/lib/i18n'
import { orderToken } from '@/lib/orders-store'
import { NO_PROVIDERS, canChooseProvider, type PaymentProviders } from '@/lib/checkout'
import { payFailure, payStartProvider, paymentUrl, waitFor } from '@/lib/checkout-pay'
import {
  choiceShown,
  optionCharge,
  optionLocked,
  optionOff,
  parseRefusal,
  pickOption,
  startOption,
  type OrderPayment,
  type PayOption,
} from '@/lib/pay-options'
import { usePageRestore } from '@/lib/page-restore'
import { PaymentChoice } from '@/components/site/PaymentChoice'
import { PayOptionChoice } from '@/components/site/PayOptionChoice'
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
 *
 * Варианты оплаты — в рублях, в долларах, в евро (пачка 11, `options`): когда
 * среди них есть иностранный (`choiceShown`), над кнопкой «Как будете платить»
 * вместо выбора способа, и ссылка просится выбранным вариантом (`option`),
 * а провайдера решает админка. Отмечен вариант начатой оплаты (`currentOption`
 * — по валюте оплаты заказа), иначе выбранный на оформлении (`savedOption`),
 * иначе первый; сменить можно. Закрепляет вариант только ответ админки
 * `busy` (жива ссылка в другой валюте) — и только до его срока: через
 * `retryAfter` выбор возвращается сам, и «сменить можно через N мин»
 * сбывается (ревью сдачи, С-1, `optionLocked`). Начатая оплата (`lock`) вариант
 * не закрепляет: у Продамуса отказ банка статус не меняет, и закрепление было
 * бы вечным. Кнопка называет сумму в валюте варианта: вариант в валюте
 * начатой оплаты (`payment`) — её сумму (откроется та же ссылка), иначе
 * пересчёт `rubTotal` по курсу варианта.
 * Без иностранных вариантов кнопка прежняя.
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
  helpOpen = false,
  contacts,
  onError,
  options = NO_OPTIONS,
  currentOption = null,
  savedOption = null,
  rubTotal,
  payment,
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
  /** Контакты менеджера под кнопкой — раскрыть сразу (`payHelpOpen`). */
  helpOpen?: boolean
  /**
   * Контакты магазина — для «оплата проверяется, свяжитесь с магазином» и под
   * кнопкой: той, у кого карты в этой валюте нет или оплата не проходит, ждать
   * и повторять не обязательно (С-4 сквозной проверки, поиск тупиков 09.11).
   */
  contacts?: ShopContacts
  /** Своё сообщение у кнопки появилось или ушло — родитель уберёт свою тревогу. */
  onError?: (shown: boolean) => void
  /** Варианты оплаты страны заказа (пачка 11): в рублях, в долларах, в евро. */
  options?: readonly PayOption[]
  /** Вариант начатой оплаты — по валюте оплаты заказа; не начинали — `null`. */
  currentOption?: string | null
  /** Вариант, выбранный на оформлении в этом браузере (lib/orders-store). */
  savedOption?: string | null
  /** Сумма заказа в рублях — для сумм вариантов в валюте. */
  rubTotal?: number
  /** Оплата заказа в валюте (пачка 11): закреплённый вариант называет её сумму. */
  payment?: OrderPayment
}) {
  const p = CONTENT[lang].checkout.pay
  // Прежний способ — если магазин его ещё предлагает: иначе закреплять нечего.
  const previous = current && providers.providers.includes(current) ? current : null
  /**
   * Админка отказала в смене способа (`busy`) — закрепляем до срока её ответа
   * (`heldFor`, секунды): потом выбор снова виден, а сообщение уходит.
   */
  const [held, setHeld] = useState(false)
  const [heldFor, setHeldFor] = useState(0)
  const locked = (lock || held) && previous !== null
  // Варианты в рублях и валюте (пачка 11) — вместо способов, когда есть иностранный.
  const optMode = choiceShown(options)
  const prevOption = currentOption && options.some((o) => o.id === currentOption) ? currentOption : null
  const optLocked = optionLocked(optMode, held, prevOption)
  const chooseOpt = optMode && !optLocked
  const [pickedOption, setOption] = useState(() => startOption(options, currentOption, savedOption))
  // Заказ ниже минимума варианта — вариант виден, но не отмечается (lib/pay-options).
  const optionId =
    // Закреплён ответом `busy`: открывается живая ссылка. Карта и СБП оба в рублях — по заказу их не
    // различить, точнее выбранный на оформлении; не угадали — рядом «выбрать другой способ».
    optLocked && prevOption
      ? startOption(options, currentOption, savedOption)
      : pickOption(options, pickedOption, (o) => optionOff(o, rubTotal))
  /** Покупательница подтвердила: прежней ссылкой оплатить не вышло, новая — сразу. */
  const [replace, setReplace] = useState(false)
  const choose = !optMode && canChooseProvider(providers) && !locked
  const [picked, setProvider] = useState(() => payStartProvider(providers, current, refused))
  const provider = locked && previous ? previous : picked
  // Сумма на кнопке: вариант в валюте — в ней (начатой оплаты — её сумма),
  // рубли — как раньше (`amount`, когда цены на витрине не в рублях).
  const opt = optMode ? (options.find((o) => o.id === optionId) ?? null) : null
  const optSum =
    opt && opt.currency !== 'RUB'
      ? payment?.currency === opt.currency
        ? formatAmount(payment.amount, payment.currency, lang)
        : chargeText(opt, rubTotal, lang)
      : null
  const shownAmount = opt && opt.currency !== 'RUB' ? (optSum ?? undefined) : amount
  const group = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Оплату сверяет магазин (409 без срока по Продамусу): платить снова нельзя. */
  const [review, setReview] = useState(false)
  // Срок `busy` истёк — выбор снова виден, сообщение уходит. Родитель может
  // передать новую функцию на каждой отрисовке — таймер от этого
  // перезапускаться не должен.
  const onErrorRef = useRef(onError)
  useEffect(() => {
    onErrorRef.current = onError
  })
  useEffect(() => {
    if (!heldFor) return
    const id = window.setTimeout(() => {
      setHeld(false)
      setHeldFor(0)
      setError(null)
      onErrorRef.current?.(false)
    }, heldFor * 1000)
    return () => window.clearTimeout(id)
  }, [heldFor])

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
    // Варианты (пачка 11) — уходит вариант, всегда: без него админка выдала
    // бы рубли, а оплату могли начинать в долларах.
    const send = choose || locked ? provider : ''
    const pick = optMode && optionId ? { option: optionId, ...(replace ? { replaceLive: true } : {}) } : send ? { provider: send } : {}
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(number)}/pay`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-order-token': token },
        body: JSON.stringify({ lang, ...pick, ...(country ? { country } : {}) }),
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
      const fail = payFailure(res.status, payload, choose || chooseOpt, locked || optLocked, current)
      if (fail.kind === 'busy') {
        // Ссылка Продамуса жива: выбор прячем, и кнопкой откроется та же
        // ссылка прежним способом. Заказ не перечитываем: он не изменился, а
        // перечитывание спрятало бы это объяснение.
        setHeld(true)
        setHeldFor(fail.seconds)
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
      } else if (fail.kind === 'option') {
        // Вариант выключен, курса нет или заказ ниже минимума: заказ цел, рядом другие варианты.
        const why = parseRefusal(fail.refusal)
        say(
          why.reason === 'below_min'
            ? p.errBelowMin
                .replace('{min}', formatAmount(why.min, why.currency, lang))
                .replace('{sum}', formatAmount(why.amount, why.currency, lang))
            : p.errOption,
        )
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
      {chooseOpt ? (
        // Как будете платить (пачка 11): пока открывается оплата, вариант не меняется.
        <fieldset className="mb-6 max-w-xl" disabled={busy}>
          <legend className="t-label t-muted">{CONTENT[lang].checkout.payHow}</legend>
          <PayOptionChoice
            lang={lang}
            name={`pay-${group}`}
            options={options}
            value={optionId}
            onChange={(id) => {
              setOption(id)
              say(null)
            }}
            rubTotal={rubTotal ?? null}
            className="mt-3"
          />
        </fieldset>
      ) : choose ? (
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
        {busy ? p.paying : shownAmount ? `${label ?? p.pay} · ${shownAmount}` : (label ?? p.pay)}
      </button>
      {error ? (
        <p className="t-label mt-3 max-w-xl" role="alert">
          {error}
        </p>
      ) : null}
      {/* Живая ссылка держит смену способа, а оплатить ею не вышло (карта не подошла): ждать час
          незачем. Другой способ — после явного подтверждения: вторая оплата видна магазину. */}
      {optLocked ? (
        <button
          type="button"
          className="lnk tap t-label mt-3 block text-start"
          onClick={() => {
            setHeld(false)
            setHeldFor(0)
            setReplace(true)
            say(p.replaceNote)
          }}
        >
          {p.replaceLive}
        </button>
      ) : null}
      {/* Живой человек — у кнопки, а не в подвале: карты этой валюты нет, ссылка
          не открывается, банк отказывает снова — «напишите нам» должно вести
          куда-то прямо здесь (раньше контакты были только у `busy`). Спокойно
          ждём оплату — одной строкой, сообщение или `helpOpen` — раскрыто. */}
      {contacts ? (
        <details className="mt-6 max-w-xl" open={helpOpen || Boolean(error)}>
          <summary className="lnk tap t-label cursor-pointer">{p.help}</summary>
          <SellerContacts
            lang={lang}
            contacts={contacts}
            subject={`${CONTENT[lang].checkout.status.title} ${number}`}
            className="mt-4"
          />
        </details>
      ) : null}
    </div>
  )
}

const NO_OPTIONS: readonly PayOption[] = []

/** Сумма варианта в валюте по сумме заказа в рублях; суммы нет — `null`, кнопка без суммы. */
function chargeText(option: PayOption, rubTotal: number | undefined, lang: Locale): string | null {
  const c = rubTotal === undefined ? null : optionCharge(option, rubTotal)
  return c ? formatAmount(c.amount, c.currency, lang) : null
}
