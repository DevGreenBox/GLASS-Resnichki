'use client'

import { useEffect, useState } from 'react'
import { CONTENT, type ShopContacts } from '@/lib/content'
import { approxKey, chargeAmounts, rateKind, type Locale } from '@/lib/i18n'
import { useStore } from '@/components/StoreProvider'
import { orderCountry, orderOption, orderToken } from '@/lib/orders-store'
import { NO_COUNTRY_PROVIDERS, isPayable, type CountryProviders, type OrderState } from '@/lib/checkout'
import {
  FAST_POLLS,
  donePayView,
  payHelpOpen,
  payTextShown,
  pollStep,
  providersFor,
  shopContacts,
  type PaymentFlag,
} from '@/lib/checkout-pay'
import { usePageRestore } from '@/lib/page-restore'
import { deliveryTrouble, doneLeadShown, doneTitle, orderCountryOf, orderSituation } from '@/lib/order-facts'
import { NO_COUNTRY_OPTIONS, foreignShown, optionOfCurrency, optionsFor, type CountryOptions } from '@/lib/pay-options'
import { paymentLine } from '@/components/site/PayOptionChoice'
import { DeliveryTrouble } from '@/components/site/DeliveryTrouble'
import { OrderCancelled } from '@/components/site/OrderCancelled'
import { OrderReview } from '@/components/site/OrderReview'
import { PayButton } from '@/components/site/PayButton'
import { SellerContacts } from '@/components/site/SellerContacts'

/**
 * Итог онлайн-оплаты на странице «заказ принят» — вместе с заголовком и
 * номером заказа над ним.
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
 * сначала часто, с нарастающей паузой, потом раз в 30 с ещё около 10 минут,
 * потом — «Проверить статус» вместо обещания «обновится сам». Правило —
 * lib/checkout-pay.
 *
 * Способы у кнопки — страны заказа (её отдаёт админка; нет — браузер помнит её
 * рядом с ключом). Онлайн-оплаты у этой страны нет (заказ тогда оформлен
 * «счётом») — ни повтора, ни «не удалось открыть»: «заказ сохранён, магазин
 * свяжется с вами».
 *
 * Вернулись из банка кнопкой «Назад» (страница из bfcache) — заказ
 * перечитывается, признак `payment=error` больше не действует: после него
 * покупатель уже открывал оплату, и тревога устарела.
 *
 * Заказ отменён — ни ожидания банка, ни опроса, ни «Оплатить», каким бы ни
 * был способ: что сказать об отмене, решают поздние деньги, оплата и причина
 * (lib/order-facts, `orderSituation`) — «деньги пришли после отмены — вернём»
 * с контактами (Т1), «оплата не поступила» (автоотмена, docs/21 §2),
 * «отменён магазином» с контактами (Н10), «деньги вернём» с контактами,
 * «деньги возвращены» или просто «заказ отменён» — и «Оформить заново», если
 * деньги не у магазина. Оплата на проверке у магазина (Н1) — «повторно
 * платить не нужно» и контакты, без «Оплатить» и без опроса. Обещание
 * страницы «мы свяжемся, чтобы подтвердить» (`children`) у отменённого не
 * показывается, а заголовок —
 * «Заказ отменён», а не «Заказ принят». Поэтому заголовок здесь, а не на
 * сервере: статус заказа знает только браузер (ключ к заказу лежит в нём).
 * Сервер и первая отрисовка — «Заказ принят», как почти всегда и есть; у
 * отменённого заказа заголовок сменится вместе с блоком отмены, одним кадром,
 * когда заказ прочитан. Ключа к заказу в браузере нет — «статус заказа здесь
 * не виден», а не «заказ принят» (пачка 16: выдуманный номер в адресе
 * показывал «ЗАКАЗ ПРИНЯТ»), как только прочитано хранилище.
 *
 * У кнопки «Оплатить» своё сообщение (отказ в смене способа, «оплата уже
 * идёт», «оплата проверяется») — тогда «оплата не прошла» и «не удалось
 * открыть оплату» над ней прячутся: тревога на экране одна, и та, что новее
 * (`payTextShown`).
 *
 * Заказ «при получении» здесь ничего не показывает: платить онлайн нечего.
 *
 * «Мы свяжемся с вами, чтобы подтвердить…» (`children`) — только там, где это
 * правда (lib/order-facts, `doneLeadShown`, Т4): у заказа, который ждёт
 * онлайн-оплаты, его нет — читалось «платить не надо, ждите звонка», и заказ
 * отменялся сам. Магазин с онлайн-оплатой (`online`) показывает его, когда
 * заказ прочитан, — иначе оно мелькало бы и пропадало.
 *
 * Ключа к заказу в этом браузере нет (Т7: банк вернул в другой браузер,
 * ссылку открыли на другом устройстве) — статус не прочитать. Раньше
 * страница всё равно писала «ссылка на заказ сохранена в этом браузере» и
 * «мы свяжемся», и только. Теперь — «ключа здесь нет: откройте заказ по
 * ссылке из письма» и контакты магазина; «сохранена в этом браузере» — только
 * когда ключ правда здесь. Ключ читается из браузера после чтения корзины
 * (`ready`): до этого разметка совпадает с серверной.
 *
 * Сумма заказа — когда он прочитан, в его валюте, как назвала админка, без
 * пересчёта в валюту из шапки (аудит B-03). Пока заказ ждёт оплаты, а цены на
 * витрине не в рублях, — под ней та же сумма справочно, а кнопка «Оплатить»
 * называет сумму списания.
 */
export function DonePayment({
  lang,
  number,
  providers = NO_COUNTRY_PROVIDERS,
  options = NO_COUNTRY_OPTIONS,
  flag = null,
  contacts,
  online = false,
  children,
}: {
  lang: Locale
  number: string
  /** Способы онлайн-оплаты магазина по странам — для выбора у кнопки «Оплатить». */
  providers?: CountryProviders
  /** Варианты оплаты в рублях и валюте по странам (пачка 11) — для выбора у кнопки «Оплатить». */
  options?: CountryOptions
  /** Признак `payment=` в адресе: `error` — оформление не получило ссылку. */
  flag?: PaymentFlag
  /** Телефон и почта магазина — когда оплату сверяет магазин. */
  contacts?: ShopContacts
  /**
   * Магазин принимает онлайн-оплату (`ADMIK_PAYMENT_METHOD`): «мы свяжемся…»
   * ждёт, пока заказ прочитан. Нет — показывается сразу, как раньше.
   */
  online?: boolean
  /** Текст страницы под итогом оплаты («мы свяжемся…»): только где это правда (`doneLeadShown`). */
  children?: React.ReactNode
}) {
  const p = CONTENT[lang].checkout.pay
  const d = CONTENT[lang].checkout.done
  const { currency, ready, rates } = useStore()
  const [order, setOrder] = useState<OrderState | null>(null)
  /** Лежит ли в браузере ключ к заказу; показываем после `ready` — до него разметка серверная. */
  const [keyHere] = useState(() => (typeof window === 'undefined' ? null : orderToken(number) !== null))
  const hasKey = ready ? keyHere : null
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
    setPolls(FAST_POLLS)
    setReload((n) => n + 1)
  })

  // Страна — из заказа, а её нет — из этого браузера (`orderCountryOf`). Читаем,
  // когда заказ уже загружен: это происходит только в браузере, и разметка
  // сервера с первой отрисовкой не разойдётся.
  const place = order ? orderCountryOf(order.country, orderCountry(number)) : null
  const pay = order ? providersFor(providers, place) : null
  // Варианты оплаты той же страны (пачка 11). Оплату начинали — вариант её
  // валюты; нет — выбранный на оформлении (lib/orders-store).
  const optList = order ? optionsFor(options, place) : []
  const currentOption = order?.paymentProvider ? optionOfCurrency(optList, order.payment?.currency) : null
  // Заказ «счётом» (онлайн-оплаты у страны не было) — магазин свяжется сам.
  const contact = order ? shopContacts(order) : false
  // Сначала часто, с нарастающей паузой (2, 3, 5, 8, 13 с), потом раз в 30 с
  // (lib/checkout-pay, `pollStep`, аудит D-10).
  const step = pollStep(polls)
  // Поздние деньги → проверка → статусы (lib/order-facts): разбор оплаты —
  // только у открытого заказа, у закрытого и проверяемого ни опроса, ни кнопки.
  const situation = order ? orderSituation(order) : null
  const view =
    order && situation?.kind === 'open'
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

  const payOnline = order ? order.paymentMethod === 'card' || order.paymentMethod === 'sbp' : false
  // Отменён — у любого способа оплаты: заголовок и блок отмены вместо оплаты.
  const cancelled = situation?.kind === 'closed' ? situation.closed : null
  // Сумма заказа без пересчёта; справочная — только пока заказ ждёт оплаты
  // (у проверяемого деньги уже пришли: пересчитывать нечего).
  const total = order ? chargeAmounts(order.grandTotal, order.currency, currency, lang, rates) : null
  // Оплата в валюте (пачка 11) — своей строкой. Тогда, как и при выборе
  // варианта у кнопки (суммы — под вариантами), «≈ в валюте витрины» и «банк
  // спишет рубли» не к месту.
  const paidLine = order?.payment ? paymentLine(lang, order.payment, order, situation?.kind === 'open') : null
  const approx =
    order && situation?.kind === 'open' && isPayable(order) && !order.payment && !foreignShown(optList)
      ? (total?.approx ?? null)
      : null

  // Вкладка — как заголовок: у отменённого «Заказ отменён», а не «Заказ
  // принят» (П3). Её пишет сервер по шаблону «%s — GLASS», а статус знает
  // только браузер — меняем в ней название страницы, шаблон остаётся. Назад
  // не возвращаем: при уходе со страницы вкладку переписывает Next.
  // Ключа к заказу в браузере нет — не «заказ принят» (пачка 16): принят ли
  // заказ с этим номером, странице неизвестно (`doneTitle`).
  const heading = doneTitle({ cancelled: cancelled !== null, hasKey })
  const headingText = heading === 'cancelled' ? d.cancelledTitle : heading === 'noKey' ? d.noKeyTitle : d.title
  useEffect(() => {
    if (headingText === d.title) return
    const fix = () => {
      if (document.title.includes(d.title)) document.title = document.title.replace(d.title, headingText)
    }
    fix()
    // Страница динамическая, и `<title>` Next дописывает потоком, когда уже
    // отрисовано (streaming metadata, Next 16): разовая правка срабатывала
    // раньше него, и вкладка оставалась «Заказ принят». Правим и пришедший позже.
    const watch = new MutationObserver(fix)
    watch.observe(document.head, { childList: true, subtree: true, characterData: true })
    return () => watch.disconnect()
  }, [headingText, d.title])

  // Итог оплаты: пока заказ не прочитан или платить онлайн нечего — пусто.
  const block = !order ? null : cancelled ? (
    <div className="mt-8">
      <OrderCancelled lang={lang} kind={cancelled} items={order.items} contacts={contacts} />
    </div>
  ) : situation?.kind === 'review' ? (
    <div className="mt-8">
      <OrderReview lang={lang} contacts={contacts} onCheck={() => setReload((n) => n + 1)} />
    </div>
  ) : deliveryTrouble(order) ? (
    // Одно правило со страницей заказа: пока беда с доставкой не снята, «Оплатить»
    // нет, а что делать, говорит общий блок (ревью, мелочь 2). Оплата прошла — об этом
    // всё равно сказать.
    <>
      {view?.text === 'paid' ? <p className="t-h3 mt-8 max-w-xl">{p.paid}</p> : null}
      <DeliveryTrouble lang={lang} order={order} number={number} contacts={contacts} />
    </>
  ) : !view || (!payOnline && !contact) ? null : (
    <div className="mt-8 max-w-xl">
      {/* Вслух — только итог оплаты: он меняется сам, пока страница опрашивает
          заказ. Выбор способа и кнопка в живую область не входят, иначе
          диктор зачитывал бы всю радиогруппу при каждом её появлении.
          Тревога страницы уступает место сообщению кнопки, если оно есть. */}
      {payTextShown(view.text, buttonSays) ? (
        <p className={view.text === 'paid' ? 't-h3' : 't-lead'} aria-live="polite">
          {p[view.text]}
        </p>
      ) : null}
      {view.text === 'stale' ? (
        // Опрос кончился: перечитать сейчас и снова ждать банк — реже, без
        // частой минуты, в которую кнопка «Оплатить» прячется.
        <button
          type="button"
          className="btn btn-ghost btn-wide mt-6"
          onClick={() => {
            setPolls(FAST_POLLS)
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
          helpOpen={payHelpOpen(view.text)}
          contacts={contacts}
          onError={setButtonSays}
          label={view.text === 'notOpened' ? CONTENT[lang].checkout.status.retry : undefined}
          amount={approx && total ? total.charge : undefined}
          options={optList}
          currentOption={currentOption}
          savedOption={orderOption(number)}
          rubTotal={order.currency === 'RUB' ? order.grandTotal : undefined}
          payment={order.payment}
          onConflict={() => {
            setPolls(0)
            setReload((n) => n + 1)
          }}
          onReview={() => setReload((n) => n + 1)}
        />
      ) : view.text === 'unavailable' ? (
        // Онлайн-оплаты нет: «магазин свяжется» — и путь написать самой, не дожидаясь.
        <SellerContacts lang={lang} contacts={contacts ?? { phone: null, email: null }} />
      ) : null}
    </div>
  )

  return (
    <>
      <h1 className="t-h2">{headingText}</h1>
      {/* Номер — в изоляции направления: в арабской витрине дефисы номера
          иначе переставились бы справа налево. */}
      <p className="mt-8">
        <span className="t-label t-muted block">{d.number}</span>
        <span className="t-h3 block pt-1">
          <bdi dir="ltr">{number}</bdi>
        </span>
      </p>
      {total ? (
        <div className="mt-6">
          <p>
            <span className="t-label t-muted block">{d.sum}</span>
            <span className="t-h3 block pt-1">{total.charge}</span>
          </p>
          {paidLine ? <p className="t-label pt-2 max-w-xl">{paidLine}</p> : null}
          {approx ? (
            <>
              <p className="t-label t-muted pt-2">{CONTENT[lang].checkout[approxKey(rateKind(currency, rates))].replace('{sum}', approx)}</p>
              <p className="t-label t-muted max-w-xl pt-2">
                {CONTENT[lang].checkout.currencyNote.replace('{cur}', currency)}
              </p>
            </>
          ) : null}
        </div>
      ) : null}
      {block}
      {/* Ключа к заказу здесь нет — статус не прочитать: путь к нему — ссылка
          из письма, а без письма — магазин. */}
      {hasKey === false ? (
        <div className="mt-8 max-w-xl">
          <p className="t-lead">{d.noKey}</p>
          <SellerContacts lang={lang} contacts={contacts ?? { phone: null, email: null }} />
        </div>
      ) : null}
      {doneLeadShown({ online, order, hasKey }) ? children : null}
      {hasKey === true ? <p className="t-label t-muted mt-4 max-w-xl">{d.note}</p> : null}
    </>
  )
}
