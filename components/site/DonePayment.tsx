'use client'

import { useEffect, useState } from 'react'
import { CONTENT, type Seller } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import { orderCountry, orderToken } from '@/lib/orders-store'
import { NO_COUNTRY_PROVIDERS, isPayable, type CountryProviders, type OrderState } from '@/lib/checkout'
import { donePayView, pollStep, providersFor, shopContacts, type PaymentFlag } from '@/lib/checkout-pay'
import { usePageRestore } from '@/lib/page-restore'
import { OrderCancelled } from '@/components/site/OrderCancelled'
import { PayButton } from '@/components/site/PayButton'

/**
 * Частый опрос: сколько раз и с каким шагом перечитать заказ, пока банк не
 * подтвердил оплату. Дальше — реже, по общему расписанию (`pollStep`).
 */
const FAST = { count: 12, ms: 3000 }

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
 * не выдала (признак `payment=error` от оформления) — сразу «не удалось
 * открыть оплату» и повтор (аудит B-04). У заказа нет способа оплаты — оплату
 * просто не начинали: спокойное «заказ ждёт оплаты» и «Оплатить». Ждём банк
 * сначала часто, потом раз в 30 с ещё около 10 минут, потом — «Проверить
 * статус» вместо обещания «обновится сам». Правило — lib/checkout-pay.
 *
 * Способы у кнопки — страны, с которой заказ оформлен (браузер помнит её
 * рядом с ключом). Онлайн-оплаты у этой страны нет (заказ тогда оформлен
 * «счётом») — ни повтора, ни «не удалось открыть»: «заказ сохранён, магазин
 * свяжется с вами».
 *
 * Вернулись из банка кнопкой «Назад» (страница из bfcache) — заказ
 * перечитывается, признак `payment=error` больше не действует: после него
 * покупатель уже открывал оплату, и тревога устарела.
 *
 * Заказ отменён, не дождавшись денег (автоотмена админки через два часа,
 * docs/21 §2), — ни ожидания банка, ни опроса, ни «Оплатить»: «заказ
 * отменён: оплата не поступила» и «Оформить заново». Обещание страницы «мы
 * свяжемся, чтобы подтвердить» (`children`) тогда не показывается.
 *
 * У кнопки «Оплатить» своё сообщение (отказ в смене способа, «оплата уже
 * идёт») — тогда «оплата не прошла, попробуйте ещё раз» над ней прячется:
 * тревога на экране одна, и та, что новее.
 *
 * Заказ «при получении» здесь ничего не показывает: платить онлайн нечего.
 */
export function DonePayment({
  lang,
  number,
  providers = NO_COUNTRY_PROVIDERS,
  flag = null,
  contacts,
  children,
}: {
  lang: Locale
  number: string
  /** Способы онлайн-оплаты магазина по странам — для выбора у кнопки «Оплатить». */
  providers?: CountryProviders
  /** Признак `payment=` в адресе: `error` — оформление не получило ссылку. */
  flag?: PaymentFlag
  /** Телефон и почта магазина — когда оплату сверяет магазин. */
  contacts?: Pick<Seller, 'phone' | 'email'>
  /** Текст страницы под итогом оплаты («мы свяжемся…»): у отменённого заказа не нужен. */
  children?: React.ReactNode
}) {
  const p = CONTENT[lang].checkout.pay
  const [order, setOrder] = useState<OrderState | null>(null)
  const [polls, setPolls] = useState(0)
  /** Перечитать заказ вне очереди опроса: банк сказал «уже оплачен», покупатель вернулся. */
  const [reload, setReload] = useState(0)
  /** Страница разморожена из bfcache: покупатель побывал в банке, признак адреса устарел. */
  const [restored, setRestored] = useState(false)
  /** У кнопки «Оплатить» своё сообщение — «оплата не прошла» над ней прячем. */
  const [buttonSays, setButtonSays] = useState(false)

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

  // «Назад» из банка: заказ перечитываем сразу и ждём банк реже — с кнопкой
  // «Оплатить» тем же способом, а не минуту «ждём подтверждения» без неё.
  usePageRestore(() => {
    setRestored(true)
    setPolls(FAST.count)
    setReload((n) => n + 1)
  })

  // Страну читаем, когда заказ уже загружен: это происходит только в
  // браузере, и разметка сервера с первой отрисовкой не разойдётся.
  const pay = order ? providersFor(providers, orderCountry(number)) : null
  // Заказ «счётом» (онлайн-оплаты у страны не было) — магазин свяжется сам.
  const contact = order ? shopContacts(order) : false
  const step = pollStep(polls, FAST)
  const view = order
    ? donePayView({
        status: order.status,
        paymentStatus: order.paymentStatus,
        paymentProvider: order.paymentProvider,
        flag: restored && flag === 'error' ? null : flag,
        stage: step.stage,
        none: pay?.providers.none || contact,
      })
    : null
  const waiting = view?.poll ?? false
  // Таймер живёт до следующего опроса или ухода со страницы: очищается и тут, и там.
  useEffect(() => {
    if (!waiting || step.delay === null) return
    const id = setTimeout(() => setPolls((n) => n + 1), step.delay)
    return () => clearTimeout(id)
  }, [waiting, polls, step.delay])

  const online = order ? order.paymentMethod === 'card' || order.paymentMethod === 'sbp' : false
  const cancelled = online && view?.text === 'cancelled'

  // Итог оплаты: пока заказ не прочитан или платить онлайн нечего — пусто.
  const block =
    !order || !view || (!online && !contact) ? null : cancelled ? (
      <div className="mt-8">
        <OrderCancelled lang={lang} items={order.items} />
      </div>
    ) : (
      <div className="mt-8 max-w-xl">
        {/* Вслух — только итог оплаты: он меняется сам, пока страница опрашивает
            заказ. Выбор способа и кнопка в живую область не входят, иначе
            диктор зачитывал бы всю радиогруппу при каждом её появлении.
            «Оплата не прошла» уступает место сообщению кнопки, если оно есть. */}
        {view.text === 'failed' && buttonSays ? null : (
          <p className={view.text === 'paid' ? 't-h3' : 't-lead'} aria-live="polite">
            {p[view.text]}
          </p>
        )}
        {view.text === 'stale' ? (
          // Опрос кончился: перечитать сейчас и снова ждать банк — реже, без
          // частой минуты, в которую кнопка «Оплатить» прячется.
          <button
            type="button"
            className="btn btn-ghost btn-wide mt-6"
            onClick={() => {
              setPolls(FAST.count)
              setReload((n) => n + 1)
            }}
          >
            {p.check}
          </button>
        ) : null}
        {/* Пока часто ждём банк (`pending`), кнопки нет: деньги, скорее всего,
            уже в пути. Дальше она есть — тем же способом, если оплату начинали. */}
        {isPayable(order) && view.text !== 'pending' && pay && !pay.providers.none ? (
          <PayButton
            lang={lang}
            number={number}
            providers={pay.providers}
            country={pay.country}
            current={order.paymentProvider ?? null}
            lock={view.lock}
            refused={view.text === 'failed'}
            contacts={contacts}
            onError={setButtonSays}
            label={view.text === 'notOpened' ? CONTENT[lang].checkout.status.retry : undefined}
            onConflict={() => {
              setPolls(0)
              setReload((n) => n + 1)
            }}
            onReview={() => setReload((n) => n + 1)}
          />
        ) : null}
      </div>
    )

  return (
    <>
      {block}
      {cancelled ? null : children}
    </>
  )
}
