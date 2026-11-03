'use client'

import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { CONTENT } from '@/lib/content'
import { INTL_LOCALE, formatAmount, formatPrice, type Locale } from '@/lib/i18n'
import { useStore } from '@/components/StoreProvider'
import { orderToken, saveOrder } from '@/lib/orders-store'
import type { ApiErrorCode, OrderState, PaymentProviders } from '@/lib/checkout'
import { NO_PROVIDERS, isApiError, isPayable } from '@/lib/checkout'
import { PayButton } from '@/components/site/PayButton'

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
 * ссылку одноразовой по сути — дальше страница открывается без него.
 *
 * Чужой ключ и несуществующий номер дают один и тот же ответ «не найдено» —
 * так устроена админка, и иначе по разнице ответов можно перебрать номера
 * заказов.
 */
type State =
  | { kind: 'loading' }
  | { kind: 'ok'; order: OrderState }
  /** `hadToken` отличает «чужой заказ» от «нет ключа»: текст нужен разный. */
  | { kind: 'error'; code: ApiErrorCode; hadToken: boolean }

export function OrderStatusView({
  lang,
  number,
  providers = NO_PROVIDERS,
}: {
  lang: Locale
  number: string
  /** Способы онлайн-оплаты магазина — для выбора у кнопки «Оплатить». */
  providers?: PaymentProviders
}) {
  const t = CONTENT[lang]
  const s = t.checkout.status
  const { currency } = useStore()
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const fromLink = params.get('token')
  // Сюда банк возвращает покупателя, когда оплата не прошла (FailURL).
  const payFailed = params.get('payment') === 'failed'
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const token = fromLink?.trim() || orderToken(number)
    if (fromLink) {
      // Ключ из письма переносим в браузер и убираем из адреса.
      saveOrder(number, fromLink.trim())
      router.replace(pathname, { scroll: false })
    }

    // Запрос уходит и без ключа. Своей проверки «ключа нет — значит не
    // покажем» здесь нет намеренно: решает админка, и она отвечает одинаковым
    // «не найдено» и на чужой ключ, и на выдуманный номер — иначе по разнице
    // ответов перебираются номера заказов. Нам остаётся выбрать слова: без
    // ключа подсказываем открыть ссылку из письма.
    const ctrl = new AbortController()
    fetch(`/api/orders/${encodeURIComponent(number)}`, {
      headers: token ? { 'x-order-token': token } : undefined,
      signal: ctrl.signal,
    })
      .then(async (res) => {
        const payload: unknown = await res.json().catch(() => null)
        if (res.ok) {
          setState({ kind: 'ok', order: (payload as { data: OrderState }).data })
        } else {
          setState({
            kind: 'error',
            code: isApiError(payload) ? payload.error : 'upstream',
            hadToken: Boolean(token),
          })
        }
      })
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        setState({ kind: 'error', code: 'upstream', hadToken: Boolean(token) })
      })
    return () => ctrl.abort()
  }, [number, fromLink, pathname, router, attempt])

  const money = (value: number, orderCurrency: string) =>
    orderCurrency !== 'RUB'
      ? formatAmount(value, orderCurrency, lang)
      : formatPrice(value, currency, lang)

  return (
    <section className="wrap sec">
      <h1 className="t-h2">{`${s.title} ${number}`}</h1>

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
            {/* Подписи статусов приходят из админки: она ведёт их список, и
                своя карта статусов на витрине разошлась бы с ней молча. */}
            <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
              <Cell label={s.state} value={state.order.statusLabel} strong />
              <Cell label={s.payment} value={state.order.paymentStatusLabel} />
              <Cell label={s.shipping} value={state.order.deliveryStatusLabel} />
              {state.order.delivery.city ? (
                <Cell label={s.city} value={state.order.delivery.city} />
              ) : null}
              {state.order.delivery.track ? (
                <Cell label={s.track} value={state.order.delivery.track} />
              ) : null}
              {state.order.createdAt ? (
                <Cell label={s.placed} value={formatDate(state.order.createdAt, lang)} />
              ) : null}
            </dl>

            {/* Онлайн-оплата не прошла или не начиналась — заказ сохранён, и
                его можно оплатить отсюда, не оформляя заново. */}
            {isPayable(state.order) ? (
              <div className="mt-10 border-t border-[var(--color-rule)] pt-8">
                <p className="t-lead max-w-xl" role={payFailed ? 'alert' : undefined}>
                  {payFailed || state.order.paymentStatus === 'failed'
                    ? t.checkout.pay.failed
                    : t.checkout.pay.unpaid}
                </p>
                <PayButton
                  lang={lang}
                  number={number}
                  providers={providers}
                  current={state.order.paymentProvider ?? null}
                  onConflict={() => setAttempt((n) => n + 1)}
                />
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
                {state.order.discountTotal > 0 ? (
                  <Line
                    label={t.cart.promo}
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
                <span className="t-h3">{money(state.order.grandTotal, state.order.currency)}</span>
              </div>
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

function Cell({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <dt className="t-label t-muted">{label}</dt>
      <dd className={`${strong ? 't-h3' : 't-nav'} pt-1`}>{value || '—'}</dd>
    </div>
  )
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="t-label t-muted">{label}</dt>
      <dd className="t-price text-end">{value}</dd>
    </div>
  )
}
