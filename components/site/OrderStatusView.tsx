'use client'

import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { CONTENT, type ShopContacts } from '@/lib/content'
import { INTL_LOCALE, approxKey, chargeAmounts, formatAmount, rateKind, type Locale } from '@/lib/i18n'
import { useStore } from '@/components/StoreProvider'
import { orderCountry, orderLang, orderOption, orderToken, saveOrder } from '@/lib/orders-store'
import type { ApiErrorCode, CountryProviders, OrderState } from '@/lib/checkout'
import { NO_COUNTRY_PROVIDERS, isApiError, isPayable } from '@/lib/checkout'
import {
  FAST_POLLS,
  orderPayNote,
  payHelpOpen,
  paymentFlag,
  pollStep,
  providersFor,
  rateWait,
  shopContacts,
  statusText,
  waitFor,
} from '@/lib/checkout-pay'
import { usePageRestore } from '@/lib/page-restore'
import { deliveryMethod, deliveryStatusShown, deliveryTrouble, deliveryTroubleText, headlineStatus, orderCountryOf, orderSituation, payCellOf, trackView } from '@/lib/order-facts'
import { NO_COUNTRY_OPTIONS, foreignShown, optionOfCurrency, optionsFor, type CountryOptions } from '@/lib/pay-options'
import { orderDeliveryCell } from '@/lib/checkout-delivery'
import { paymentLine } from '@/components/site/PayOptionChoice'
import { OrderCancelled } from '@/components/site/OrderCancelled'
import { OrderReview } from '@/components/site/OrderReview'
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
 * Что с заказом — по фактам админки в порядке контракта (lib/order-facts,
 * `orderSituation`, docs/21 §2): деньги пришли после отмены (`latePayment`,
 * Т1) — «вернём», «вернули» или «учтены в новом заказе», а не «оплата не
 * поступила, оформите заново»; оплата на проверке у магазина
 * (`paymentUnderReview`, Н1) — «повторно платить не нужно», без «Оплатить» и
 * без опроса; отменённый — что с деньгами и почему (`cancelReason`, Н10):
 * автоотмена — «оплата не поступила» и «Оформить заново», магазин — «отменён
 * магазином» и контакты, деньги у магазина — «деньги вернём» и контакты.
 * Раньше под подписью «Отменён» не было ни слова, ни пути, а потом любая
 * отмена читалась «оплата не поступила».
 *
 * Крупный статус — самый дальний из статуса заказа, оплаты и доставки
 * (`headlineStatus`, Н8): у оплаченного и доставленного заказа он больше не
 * «Новый». Под ним — способ доставки, адрес или пункт выдачи (С-4: «проверьте
 * адрес ниже» было, а адреса не было) и трек ссылкой на отслеживание СДЭК,
 * пока номера нет — «номер появится, когда служба доставки его присвоит».
 *
 * У кнопки «Оплатить» своё сообщение — «оплата не прошла» над ней прячется:
 * тревога на экране одна, и та, что новее.
 *
 * Чужой ключ и несуществующий номер дают один и тот же ответ «не найдено» —
 * так устроена админка, и иначе по разнице ответов можно перебрать номера
 * заказов. Слова — разные (Т7): ключа в браузере нет — «откройте заказ по
 * ссылке из письма, она работает на любом устройстве» (письмо со ссылкой
 * админка шлёт и неоплаченному онлайн-заказу, с пачки 10б), а ключ был, и
 * заказ не нашёлся, — «проверьте номер или свяжитесь с магазином»: советовать
 * ссылку из письма тому, кто по ней и пришёл, значило водить по кругу. В
 * обоих случаях — контакты магазина.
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
  contacts?: ShopContacts
}) {
  const t = CONTENT[lang]
  const s = t.checkout.status
  const { currency, rates } = useStore()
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

  // Способы — страны заказа: из админки, а её нет — из этого браузера
  // (`orderCountryOf`); нет и там — без страны (lib/checkout-pay, `providersFor`).
  // Читаем, когда заказ уже загружен: это бывает только в браузере.
  const place = state.kind === 'ok' ? orderCountryOf(state.order.country, orderCountry(number)) : null
  const pay = state.kind === 'ok' ? providersFor(providers, place) : null
  // Поздние деньги → проверка → статусы (lib/order-facts). Только открытый
  // заказ дальше разбирается по оплате: у закрытого и проверяемого ни
  // «Оплатить», ни опроса.
  const situation = state.kind === 'ok' ? orderSituation(state.order) : null
  // Варианты оплаты той же страны (пачка 11). Оплату начинали — вариант её
  // валюты; нет — выбранный на оформлении в этом браузере (lib/orders-store).
  const optList = state.kind === 'ok' ? optionsFor(options, place) : []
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
  const polling =
    state.kind === 'ok' &&
    situation?.kind === 'open' &&
    isPayable(state.order) &&
    note?.poll === true &&
    step.delay !== null
  // Заказ закрыт — что сказать о деньгах, решают поздние деньги, оплата и
  // причина отмены: «оплата не поступила» только у автоотмены.
  const cancelled = situation?.kind === 'closed' ? situation.closed : null
  // Ячейка «Оплата» — в лад с блоком над ней, а не админское «Оплачен» рядом
  // с «деньги вернём» или «Ожидает» рядом с «оплата на проверке».
  const payCell = state.kind === 'ok' && situation ? payCellOf(state.order, situation) : null
  // Крупный статус: самый дальний из заказа, оплаты и доставки (Н8).
  const headline = state.kind === 'ok' ? headlineStatus(state.order) : ''
  const track = state.kind === 'ok' ? trackView(state.order) : null
  const method = state.kind === 'ok' ? deliveryMethod(state.order.delivery) : null
  const trouble = state.kind === 'ok' ? deliveryTrouble(state.order) : null
  const deliveryCell = state.kind === 'ok' ? orderDeliveryCell(state.order.deliveryTotal, state.order.delivery) : null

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
  const total = state.kind === 'ok' ? chargeAmounts(state.order.grandTotal, state.order.currency, currency, lang, rates) : null
  // Справочная сумма — только у заказа, который ждёт оплаты: у оплаченного
  // она лишь «менялась» бы вместе с валютой в шапке, у проверяемого деньги
  // уже пришли. Оплата в валюте (пачка 11) — своей строкой: «Оплачено: 25,37 $
  // (2 300 ₽ по курсу …)». Тогда, как и при выборе варианта у кнопки (суммы —
  // под вариантами), «≈ в валюте витрины» и «банк спишет рубли» не к месту.
  // «К оплате» — только у открытого заказа (С-2); «Оплачено» — всегда.
  const paidLine =
    state.kind === 'ok' && state.order.payment
      ? paymentLine(lang, state.order.payment, state.order, situation?.kind === 'open')
      : null
  const approx =
    state.kind === 'ok' &&
    situation?.kind === 'open' &&
    isPayable(state.order) &&
    !state.order.payment &&
    !foreignShown(optList)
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
              : state.code === 'rate'
                ? t.checkout.errRate.replace('{wait}', waitFor(state.wait ?? rateWait(null), t.checkout.wait))
                : s.errLoad}
          </p>
          {/* Заказ здесь не открылся — выход и живой человек, а не только повтор:
              админка может лежать дольше, чем покупательница готова нажимать.
              У лимита запросов (`rate`) срок назван — там достаточно подождать. */}
          {state.code !== 'rate' ? (
            <SellerContacts lang={lang} contacts={contacts ?? { phone: null, email: null }} />
          ) : null}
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
              <Cell
                label={s.state}
                value={
                  headline === state.order.status
                    ? statusText(s.codes.order, state.order.status, state.order.statusLabel)
                    : statusText(s.codes.order, headline, '')
                }
                strong
              />
              <Cell
                label={s.payment}
                value={
                  payCell
                    ? s[payCell]
                    : statusText(s.codes.payment, state.order.paymentStatus, state.order.paymentStatusLabel)
                }
              />
              {deliveryStatusShown(state.order) ? (
                <Cell
                  label={s.shipping}
                  value={statusText(s.codes.delivery, state.order.deliveryStatus, state.order.deliveryStatusLabel)}
                />
              ) : null}
              {/* Способ — словами витрины; незнакомый тип — подписью админки. */}
              {method || state.order.delivery.typeLabel ? (
                <Cell label={s.method} value={method ? s.methods[method] : state.order.delivery.typeLabel} />
              ) : null}
              {state.order.delivery.city ? (
                <Cell label={s.city} value={<bdi>{state.order.delivery.city}</bdi>} />
              ) : null}
              {/* Адрес курьера или пункт выдачи с кодом — то, что покупательница
                  указала (С-4). Адрес — по-русски и на арабской витрине: в изоляции. */}
              {state.order.delivery.address || state.order.delivery.pvzCode ? (
                <Cell
                  wide
                  label={state.order.delivery.type === 'pvz' ? s.point : s.address}
                  value={
                    <>
                      {state.order.delivery.address ? <bdi>{state.order.delivery.address}</bdi> : null}
                      {state.order.delivery.address && state.order.delivery.pvzCode ? ' · ' : null}
                      {/* Адреса нет (админка старее) — код с подписью, а не голый
                          «MSK2» (С-3 сквозной проверки). */}
                      {state.order.delivery.pvzCode ? (
                        state.order.delivery.address || state.order.delivery.type !== 'pvz' ? (
                          <bdi dir="ltr">{state.order.delivery.pvzCode}</bdi>
                        ) : (
                          <>
                            {s.pointCode.split('{code}')[0]}
                            <bdi dir="ltr">{state.order.delivery.pvzCode}</bdi>
                            {s.pointCode.split('{code}')[1] ?? ''}
                          </>
                        )
                      ) : null}
                    </>
                  }
                />
              ) : null}
              {track?.kind === 'link' ? (
                <Cell
                  label={s.track}
                  value={
                    <a className="lnk" href={track.href} target="_blank" rel="noopener noreferrer">
                      <bdi dir="ltr">{track.number}</bdi>
                      <span className="t-label t-muted block pt-1">{s.trackOpen}</span>
                    </a>
                  }
                />
              ) : track?.kind === 'plain' ? (
                <Cell label={s.track} value={<bdi dir="ltr">{track.number}</bdi>} />
              ) : track?.kind === 'soon' ? (
                <Cell label={s.track} value={<span className="t-label t-muted">{s.trackSoon}</span>} />
              ) : null}
              {state.order.createdAt ? (
                <Cell label={s.placed} value={formatDate(state.order.createdAt, lang)} />
              ) : null}
            </dl>

            {/* По договорённости (С-2): трека СДЭК не будет — кто и как везёт,
                скажет менеджер, а номер, если он его дал, — выше, без ссылки на
                СДЭК (`trackView` → `plain`); контакты сразу, у закрытого заказа —
                свой блок. */}
            {/* Посылка возвращается или отправка отменена, а заказ открыт: что
                делать — сказать словами, контакты сразу. */}
            {trouble ? (
              <div className="mt-8 max-w-xl" role="status">
                <p className="t-lead">{s[deliveryTroubleText(state.order) ?? 'deliveryCancelled']}</p>
                <SellerContacts
                  lang={lang}
                  contacts={contacts ?? { phone: null, email: null }}
                  subject={`${s.title} ${number}`}
                  className="mt-4"
                />
              </div>
            ) : null}

            {method === 'arranged' && !cancelled && !trouble ? (
              <div className="mt-8 max-w-xl">
                <p className="t-label t-muted">{track?.kind === 'plain' ? s.arrangedTrackNote : s.arrangedNote}</p>
                {contacts ? <SellerContacts lang={lang} contacts={contacts} className="mt-4" /> : null}
              </div>
            ) : null}

            {/* Беда с доставкой — кнопки нет: платить за то, что сейчас никто не
                повезёт, нельзя, а контакты стоят выше (`deliveryTroubleText`).
                Онлайн-оплата не прошла или не начиналась — заказ сохранён, и
                его можно оплатить отсюда, не оформляя заново. Вслух сразу —
                только отказ банка; после «Вернуться в магазин» тревоги нет.
                Онлайн-оплаты у заказа нет (у страны пустой список, заказ
                «счётом») — кнопки нет, а текст говорит, что магазин свяжется
                сам. Опрос кончился — «Проверить статус» вместо обещания. */}
            {cancelled ? (
              <div className="mt-10 border-t border-[var(--color-rule)] pt-8">
                <OrderCancelled lang={lang} kind={cancelled} items={state.order.items} contacts={contacts} />
              </div>
            ) : situation?.kind === 'review' ? (
              <div className="mt-10 border-t border-[var(--color-rule)] pt-8">
                <OrderReview lang={lang} contacts={contacts} onCheck={() => setAttempt((n) => n + 1)} />
              </div>
            ) : (isPayable(state.order) || contact) && note && pay && !trouble ? (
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
                {note.text === 'unavailable' ? (
                  // Онлайн-оплаты нет: «магазин свяжется» — и путь написать самой,
                  // не дожидаясь. У «по договорённости» контакты уже есть выше.
                  method === 'arranged' ? null : (
                    <SellerContacts lang={lang} contacts={contacts ?? { phone: null, email: null }} />
                  )
                ) : (
                  <PayButton
                    lang={lang}
                    number={number}
                    providers={pay.providers}
                    country={pay.country}
                    current={state.order.paymentProvider ?? null}
                    lock={note.lock}
                    refused={note.text === 'failed'}
                    helpOpen={payHelpOpen(note.text)}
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
                    deliveryCell === 'free'
                      ? t.cart.shippingFree
                      : deliveryCell === 'manager'
                        ? t.cart.shippingManual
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
                  <p className="t-label t-muted pt-2 text-end">{t.checkout[approxKey(rateKind(currency, rates))].replace('{sum}', approx)}</p>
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

/** `wide` — во всю ширину сетки: адрес длинный, и в половине колонки он рвался бы на слоги. */
function Cell({
  label,
  value,
  strong = false,
  wide = false,
}: {
  label: string
  value: React.ReactNode
  strong?: boolean
  wide?: boolean
}) {
  return (
    <div className={`min-w-0${wide ? ' sm:col-span-2' : ''}`}>
      <dt className="t-label t-muted">{label}</dt>
      {/* Адрес — строчными и с обычным интервалом: капслок в одну высоту
          строки слеплял бы перенесённые строки адреса. */}
      <dd className={`${strong ? 't-h3' : wide ? 't-nav normal-case leading-normal' : 't-nav'} pt-1 [overflow-wrap:anywhere]`}>
        {value || '—'}
      </dd>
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
