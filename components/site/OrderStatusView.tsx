'use client'

import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { CONTENT, type Seller } from '@/lib/content'
import { INTL_LOCALE, chargeAmounts, formatAmount, type Locale } from '@/lib/i18n'
import { useStore } from '@/components/StoreProvider'
import { orderCountry, orderLang, orderOption, orderToken, saveOrder } from '@/lib/orders-store'
import type { ApiErrorCode, CountryProviders, OrderState } from '@/lib/checkout'
import { NO_COUNTRY_PROVIDERS, isApiError, isPayable } from '@/lib/checkout'
import {
  FAST_POLLS,
  cancelKind,
  orderPayNote,
  paymentCell,
  paymentFlag,
  pollStep,
  providersFor,
  rateWait,
  shopContacts,
  statusText,
  waitFor,
} from '@/lib/checkout-pay'
import { usePageRestore } from '@/lib/page-restore'
import { NO_COUNTRY_OPTIONS, choiceShown, optionOfCurrency, optionsFor, type CountryOptions } from '@/lib/pay-options'
import { paymentLine } from '@/components/site/PayOptionChoice'
import { OrderCancelled } from '@/components/site/OrderCancelled'
import { PayButton } from '@/components/site/PayButton'
import { SellerContacts } from '@/components/site/SellerContacts'

/** `wait` — для `rate` (429): через сколько секунд повторить. */
type Loaded = { ok: true; order: OrderState } | { ok: false; code: ApiErrorCode; wait?: number }

/** Заказ с ручки витрины. Отмену (`AbortError`) пробрасывает — её молча гасит вызывающий. */
async function loadOrder(number: string, token: string | null, signal: AbortSignal): Promise<Loaded> {
  const res = await fetch(`/api/orders/${encodeURIComponent(number)}`, {
    headers: token ? { 'x-order-token': token } : undefined,
    signal,
  })
  const payload: unknown = await res.json().catch(() => null)
  if (res.ok) return { ok: true, order: (payload as { data: OrderState }).data }
  const code = isApiError(payload) ? payload.error : 'upstream'
  return { ok: false, code, ...(code === 'rate' ? { wait: rateWait(payload) } : {}) }
}

/**
 * Статус заказа.
 *
 * Открывается двумя путями, и оба обязаны работать:
 *   1. ссылкой из письма — `/orders/<номер>?token=<ключ>`, с любого устройства;
 *   2. с того же устройства, где заказ оформляли, — ключ лежит в браузере.
 *
 * Ключ из адреса сохраняется в браузер и из адресной строки убирается: он
 * открывает заказ без всякой другой проверки, а адрес остаётся в истории,
 * уезжает в заголовке Referer и попадает в журналы. Сохранённый ключ делает
 * ссылку одноразовой по сути — дальше страница открывается без него. Если
 * хранилище браузера запрещено, ключ до закрытия вкладки держит память
 * (lib/orders-store) — иначе ссылка из письма не открывала заказ никогда.
 *
 * Сюда же эквайринг возвращает покупателя без оплаты: `payment=failed` —
 * отказ банка, `payment=return` — «Вернуться в магазин» Продамуса, где
 * тревоги нет (lib/checkout-pay, `orderPayNote`). Оплату начинали — способ
 * закреплён и статус перечитывается, с каким бы адресом ни пришли (ссылка из
 * письма тоже). Вернулись из банка кнопкой «Назад» (bfcache) — заказ
 * перечитывается, а признак адреса устарел и больше не действует.
 *
 * Заказ «счётом» (онлайн-оплаты у страны не было) — «магазин свяжется с
 * вами», без кнопки «Оплатить».
 *
 * Отменённый заказ — что с деньгами и «Оформить заново»: позиции обратно в
 * корзину (`cancelKind`). Онлайн-заказ, который админка отменила без оплаты
 * (через два часа, docs/21 §2), — «оплата не поступила»; оплаченный и
 * отменённый — «деньги вернём» и контакты; заказ «счётом» — «заказ отменён».
 * Раньше под подписью «Отменён» не было ни слова, ни пути.
 *
 * У кнопки «Оплатить» своё сообщение — «оплата не прошла» над ней прячется:
 * тревога на экране одна, и та, что новее.
 *
 * Чужой ключ и несуществующий номер дают один и тот же ответ «не найдено» —
 * так устроена админка, и иначе по разнице ответов можно перебрать номера
 * заказов.
 *
 * Суммы — в валюте заказа, как их назвала админка, без пересчёта в валюту
 * из шапки: раньше у оплаченного заказа «менялась» сумма при её смене (аудит
 * B-03). Справочная сумма в валюте витрины («≈») — только пока заказ ждёт
 * оплаты: тогда же кнопка «Оплатить» называет сумму списания.
 *
 * Статусы — на языке витрины по коду (`statusText`): подписи админки только
 * русские и остаются запасными (аудит B-08).
 *
 * Ссылка из письма ведёт на `/orders/<номер>` без языка, и сервер берёт язык
 * браузера. Заказ оформляли в этом браузере на другом языке — страница
 * переводит на него (`orderLang`). Заказ с другого устройства — языка в
 * браузере нет, и в заказе админки его тоже нет: остаётся язык браузера.
 */
type State =
  | { kind: 'loading' }
  | { kind: 'ok'; order: OrderState }
  /** `hadToken` отличает «чужой заказ» от «нет ключа»: текст нужен разный. */
  | { kind: 'error'; code: ApiErrorCode; hadToken: boolean; wait?: number }

export function OrderStatusView({
  lang,
  number,
  providers = NO_COUNTRY_PROVIDERS,
  options = NO_COUNTRY_OPTIONS,
  contacts,
}: {
  lang: Locale
  number: string
  /** Способы онлайн-оплаты магазина по странам — для выбора у кнопки «Оплатить». */
  providers?: CountryProviders
  /** Варианты оплаты в рублях и валюте по странам (пачка 11) — для выбора у кнопки «Оплатить». */
  options?: CountryOptions
  /** Телефон и почта магазина — когда оплату сверяет магазин. */
  contacts?: Pick<Seller, 'phone' | 'email'>
}) {
  const t = CONTENT[lang]
  const s = t.checkout.status
  const { currency } = useStore()
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const fromLink = params.get('token')
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [polls, setPolls] = useState(0)
  /** Страница разморожена из bfcache: покупатель побывал в банке после этого признака. */
  const [restored, setRestored] = useState(false)
  /** У кнопки «Оплатить» своё сообщение — «оплата не прошла» над ней прячем. */
  const [buttonSays, setButtonSays] = useState(false)
  // С чем вернул эквайринг: отказ банка или просто ушли со страницы оплаты.
  const flag = restored ? null : paymentFlag(params.get('payment'))
  // Оформление привело сюда повтором по прежнему ключу, а заказ с тех пор
  // поправили (аудит A-21 Б): `changed` — создан точно с прежними данными,
  // `check` — какой из вариантов ушёл в заказ, неизвестно (lib/checkout-pay,
  // `repeatNote`).
  const repeat = params.get('repeat')
  const repeatText = repeat === 'changed' ? s.changed : repeat === 'check' ? s.repeatCheck : null

  // «Назад» из банка: перечитать заказ и снова ждать банк с начала расписания.
  usePageRestore(() => {
    setRestored(true)
    setPolls(0)
    setAttempt((n) => n + 1)
  })

  useEffect(() => {
    const token = fromLink?.trim() || orderToken(number)
    if (fromLink) {
      // Ключ из письма переносим в браузер и убираем из адреса. Остальное в
      // адресе (признак оплаты) остаётся: по нему выбираются слова.
      saveOrder(number, fromLink.trim())
      const rest = new URLSearchParams(window.location.search)
      rest.delete('token')
      const query = rest.size ? `?${rest}` : ''
      // Заказ оформляли в этом браузере на другом языке, а язык ссылки из
      // письма выбрал сервер по браузеру — ведём на язык заказа. Ключ уже в
      // хранилище, в адрес он не нужен. Переход полный, `location.replace`:
      // у каждого языка свой корневой макет (`<html lang dir>`), и Next всё
      // равно перезагрузил бы страницу.
      const home = orderLang(number)
      if (home && home !== lang) {
        window.location.replace(`/${home}/orders/${encodeURIComponent(number)}${query}`)
        return
      }
      router.replace(`${pathname}${query}`, { scroll: false })
    }

    // Запрос уходит и без ключа. Своей проверки «ключа нет — значит не
    // покажем» здесь нет намеренно: решает админка, и она отвечает одинаковым
    // «не найдено» и на чужой ключ, и на выдуманный номер — иначе по разнице
    // ответов перебираются номера заказов. Нам остаётся выбрать слова: без
    // ключа подсказываем открыть ссылку из письма.
    const ctrl = new AbortController()
    loadOrder(number, token, ctrl.signal)
      .then((r) => {
        setState(
          r.ok
            ? { kind: 'ok', order: r.order }
            : { kind: 'error', code: r.code, hadToken: Boolean(token), wait: r.wait },
        )
      })
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        setState({ kind: 'error', code: 'upstream', hadToken: Boolean(token) })
      })
    return () => ctrl.abort()
  }, [number, fromLink, pathname, router, attempt, lang])

  // Способы — страны, с которой заказ оформляли в этом браузере; заказ из
  // письма на другом устройстве — без страны (lib/checkout-pay, `providersFor`).
  // Читаем, когда заказ уже загружен: это бывает только в браузере.
  const pay = state.kind === 'ok' ? providersFor(providers, orderCountry(number)) : null
  // Варианты оплаты той же страны (пачка 11). Оплату начинали — вариант её
  // валюты; нет — выбранный на оформлении в этом браузере (lib/orders-store).
  const optList = state.kind === 'ok' ? optionsFor(options, orderCountry(number)) : []
  const currentOption =
    state.kind === 'ok' && state.order.paymentProvider ? optionOfCurrency(optList, state.order.payment?.currency) : null
  // Заказ «счётом» — онлайн-оплаты у него нет, магазин свяжется сам.
  const contact = state.kind === 'ok' && shopContacts(state.order)
  // Тихо перечитываем заказ, когда оплату начинали: уведомление банка приходит
  // с задержкой, и «статус обновится сам» должно сбыться на экране, а не после
  // перезагрузки. Сначала часто, с нарастающей паузой (2, 3, 5, 8, 13 с), потом
  // раз в 30 с ещё около 10 минут, потом кнопка «Проверить статус»
  // (lib/checkout-pay, `pollStep`, аудит D-10).
  const step = pollStep(polls)
  // Что писать над «Оплатить», закреплять ли способ и перечитывать ли заказ —
  // по признаку, статусу и стадии опроса.
  const note =
    state.kind === 'ok'
      ? orderPayNote({
          status: state.order.status,
          paymentStatus: state.order.paymentStatus,
          paymentProvider: state.order.paymentProvider,
          flag,
          stage: step.stage,
          none: pay?.providers.none || contact,
        })
      : null
  const polling = state.kind === 'ok' && isPayable(state.order) && note?.poll === true && step.delay !== null
  // Заказ отменён — что сказать о деньгах, решает оплата и способ: «оплата не
  // поступила» только у онлайн-заказа без денег.
  const cancelled = state.kind === 'ok' ? cancelKind(state.order) : null
  // Ячейка «Оплата» у закрытого заказа — в лад с блоком отмены, а не админское
  // «Оплачен» рядом с «деньги вернём».
  const payCell = state.kind === 'ok' ? paymentCell(state.order) : null

  // Тихое перечитывание: сбой связи здесь не заменяет заказ ошибкой — на
  // экране остаётся прежний статус, а следующая попытка будет через шаг.
  // Таймер и запрос гасятся при уходе со страницы и перед следующим шагом.
  useEffect(() => {
    if (!polling || step.delay === null) return
    const ctrl = new AbortController()
    const id = setTimeout(() => {
      loadOrder(number, orderToken(number), ctrl.signal)
        .then((r) => {
          if (r.ok) setState({ kind: 'ok', order: r.order })
        })
        .catch(() => {})
        .finally(() => {
          if (!ctrl.signal.aborted) setPolls((n) => n + 1)
        })
    }, step.delay)
    return () => {
      clearTimeout(id)
      ctrl.abort()
    }
  }, [polling, polls, number, step.delay])

  // Суммы заказа — в его валюте, как пришли из админки, без пересчёта.
  const money = (value: number, orderCurrency: string) => formatAmount(value, orderCurrency, lang)
  const total = state.kind === 'ok' ? chargeAmounts(state.order.grandTotal, state.order.currency, currency, lang) : null
  // Справочная сумма — только у заказа, который ждёт оплаты: у оплаченного
  // она лишь «менялась» бы вместе с валютой в шапке.
  // Оплата в валюте (пачка 11) — своей строкой: «Оплачено: 25,37 $ (2 300 ₽ по
  // курсу …)». Тогда, как и при выборе варианта у кнопки (суммы — под
  // вариантами), «≈ в валюте витрины» и «банк спишет рубли» не к месту.
  const paidLine = state.kind === 'ok' && state.order.payment ? paymentLine(lang, state.order.payment, state.order) : null
  const approx =
    state.kind === 'ok' && isPayable(state.order) && !state.order.payment && !choiceShown(optList)
      ? (total?.approx ?? null)
      : null

  return (
    <section className="wrap sec">
      {/* Номер — латиницей и цифрами: в арабской витрине без изоляции его
          дефисы переставились бы справа налево. */}
      <h1 className="t-h2">
        {s.title} <bdi dir="ltr">{number}</bdi>
      </h1>

      {/* Изменения после потерянного ответа не учтены — над заказом, до
          состава и сумм: ниже как раз видно, что именно заказано. */}
      {repeatText ? (
        <div className="mt-8 max-w-xl" role="status">
          <p className="t-lead" style={{ color: 'var(--color-sale)' }}>
            {repeatText}
          </p>
          {/* Контактов страница не получила (оплата при получении) — ссылка
              на страницу контактов: так рисует SellerContacts пустые. */}
          <SellerContacts lang={lang} contacts={contacts ?? { phone: null, email: null }} />
        </div>
      ) : null}

      {state.kind === 'loading' ? (
        <p className="t-lead t-muted mt-8" aria-live="polite">
          {s.loading}
        </p>
      ) : null}

      {state.kind === 'error' ? (
        <div className="mt-8">
          <p className="t-lead t-muted max-w-xl">
            {state.code === 'not-found'
              ? state.hadToken
                ? s.notFound
                : s.noToken
              : state.code === 'not-configured'
                ? t.checkout.errOff
                : state.code === 'rate'
                  ? t.checkout.errRate.replace('{wait}', waitFor(state.wait ?? rateWait(null), t.checkout.wait))
                  : t.checkout.errNetwork}
          </p>
          {state.code !== 'not-found' ? (
            <button
              type="button"
              className="btn btn-ghost btn-wide mt-6"
              onClick={() => setAttempt((n) => n + 1)}
            >
              {s.retry}
            </button>
          ) : null}
        </div>
      ) : null}

      {state.kind === 'ok' ? (
        <div className="mt-10 grid gap-12 lg:grid-cols-12 lg:gap-[var(--col-gap)]">
          <div className="lg:col-span-7">
            {/* Статусы — по коду, на языке витрины: подписи админки только
                русские, и на /en и /ar покупатель читал «Новый», «Ожидает»
                (аудит B-08). Код, которого витрина не знает, — подписью
                админки. «Оплата» у отменённого или возвращённого заказа с
                деньгами (`paymentCell`) — своя: «Ожидает возврата» или
                «Возвращено». */}
            <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
              <Cell label={s.state} value={statusText(s.codes.order, state.order.status, state.order.statusLabel)} strong />
              <Cell
                label={s.payment}
                value={
                  payCell
                    ? s[payCell]
                    : statusText(s.codes.payment, state.order.paymentStatus, state.order.paymentStatusLabel)
                }
              />
              <Cell
                label={s.shipping}
                value={statusText(s.codes.delivery, state.order.deliveryStatus, state.order.deliveryStatusLabel)}
              />
              {state.order.delivery.city ? (
                <Cell label={s.city} value={state.order.delivery.city} />
              ) : null}
              {state.order.delivery.track ? (
                <Cell label={s.track} value={<bdi dir="ltr">{state.order.delivery.track}</bdi>} />
              ) : null}
              {state.order.createdAt ? (
                <Cell label={s.placed} value={formatDate(state.order.createdAt, lang)} />
              ) : null}
            </dl>

            {/* Онлайн-оплата не прошла или не начиналась — заказ сохранён, и
                его можно оплатить отсюда, не оформляя заново. Вслух сразу —
                только отказ банка; после «Вернуться в магазин» тревоги нет.
                Онлайн-оплаты у заказа нет (у страны пустой список, заказ
                «счётом») — кнопки нет, а текст говорит, что магазин свяжется
                сам. Опрос кончился — «Проверить статус» вместо обещания. */}
            {cancelled ? (
              <div className="mt-10 border-t border-[var(--color-rule)] pt-8">
                <OrderCancelled lang={lang} kind={cancelled} items={state.order.items} contacts={contacts} />
              </div>
            ) : (isPayable(state.order) || contact) && note && pay ? (
              <div className="mt-10 border-t border-[var(--color-rule)] pt-8">
                {/* «Оплата не прошла» уступает место сообщению кнопки, если оно есть. */}
                {note.text === 'failed' && buttonSays ? null : (
                  <p className="t-lead max-w-xl" role={note.alert ? 'alert' : undefined}>
                    {t.checkout.pay[note.text]}
                  </p>
                )}
                {note.text === 'stale' ? (
                  // Перечитать сейчас и снова ждать банк — уже реже.
                  <button
                    type="button"
                    className="btn btn-ghost btn-wide mt-6"
                    onClick={() => {
                      setPolls(FAST_POLLS)
                      setAttempt((n) => n + 1)
                    }}
                  >
                    {t.checkout.pay.check}
                  </button>
                ) : null}
                {note.text === 'unavailable' ? null : (
                  <PayButton
                    lang={lang}
                    number={number}
                    providers={pay.providers}
                    country={pay.country}
                    current={state.order.paymentProvider ?? null}
                    lock={note.lock}
                    refused={note.text === 'failed'}
                    contacts={contacts}
                    // Цены на витрине не в рублях — кнопка называет сумму списания.
                    amount={approx && total ? total.charge : undefined}
                    options={optList}
                    currentOption={currentOption}
                    savedOption={orderOption(number)}
                    rubTotal={state.order.currency === 'RUB' ? state.order.grandTotal : undefined}
                    payment={state.order.payment}
                    onError={setButtonSays}
                    onConflict={() => {
                      // Заказ перечитываем и ждём банк заново — с частого опроса.
                      setPolls(0)
                      setAttempt((n) => n + 1)
                    }}
                    onReview={() => setAttempt((n) => n + 1)}
                  />
                )}
              </div>
            ) : null}

            <h2 className="t-h3 mt-12 border-t border-[var(--color-rule)] pt-8">{s.items}</h2>
            <ul className="mt-4 flex flex-col">
              {state.order.items.map((item) => (
                <li
                  key={`${item.sku}-${item.name}`}
                  className="flex items-start justify-between gap-4 border-b border-[var(--color-rule)] py-4"
                >
                  <span>
                    <span className="t-label block">{item.name}</span>
                    <span className="t-label t-muted block pt-1">{`${item.sku} · ${item.qty}`}</span>
                  </span>
                  <span className="t-price whitespace-nowrap">
                    {money(item.lineTotal, state.order.currency)}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <aside className="lg:col-span-5">
            <div className="border-t border-[var(--color-ink)] pt-6">
              <dl className="flex flex-col gap-2">
                <Line
                  label={t.cart.subtotal}
                  value={money(state.order.itemsTotal, state.order.currency)}
                />
                {/* Код — если админка его отдала: «Промокод QA150 − 129 ₽». */}
                {state.order.discountTotal > 0 ? (
                  <Line
                    label={
                      state.order.promoCode ? (
                        <>
                          {t.cart.promo} <bdi dir="ltr">{state.order.promoCode}</bdi>
                        </>
                      ) : (
                        t.cart.promo
                      )
                    }
                    value={`− ${money(state.order.discountTotal, state.order.currency)}`}
                  />
                ) : null}
                <Line
                  label={t.cart.shipping}
                  value={
                    state.order.deliveryTotal === 0
                      ? t.cart.shippingFree
                      : money(state.order.deliveryTotal, state.order.currency)
                  }
                />
              </dl>
              <hr className="hr my-5" />
              <div className="flex items-baseline justify-between gap-4">
                <span className="t-h3">{s.sum}</span>
                <span className="t-h3">{total?.charge}</span>
              </div>
              {paidLine ? <p className="t-label pt-2 text-end">{paidLine}</p> : null}
              {/* Заказ ждёт оплаты, а цены на витрине не в рублях — та же сумма
                  справочно и кто пересчитает рубли. */}
              {approx ? (
                <>
                  <p className="t-label t-muted pt-2 text-end">{t.checkout.approx.replace('{sum}', approx)}</p>
                  <p className="t-label t-muted pt-2">{t.checkout.currencyNote.replace('{cur}', currency)}</p>
                </>
              ) : null}
            </div>
          </aside>
        </div>
      ) : null}

      <Link href={`/${lang}/catalog`} className="lnk tap t-label t-muted mt-12 inline-block">
        {t.checkout.done.toShop}
      </Link>
    </section>
  )
}

/** Дата заказа по правилам языка витрины, а не браузера. */
function formatDate(iso: string, lang: Locale): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat(INTL_LOCALE[lang], { dateStyle: 'long' }).format(date)
}

function Cell({ label, value, strong = false }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <div>
      <dt className="t-label t-muted">{label}</dt>
      <dd className={`${strong ? 't-h3' : 't-nav'} pt-1`}>{value || '—'}</dd>
    </div>
  )
}

function Line({ label, value }: { label: React.ReactNode; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="t-label t-muted">{label}</dt>
      <dd className="t-price text-end">{value}</dd>
    </div>
  )
}
