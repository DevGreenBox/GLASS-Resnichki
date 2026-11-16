'use client'

import Link from 'next/link'
import Image from 'next/image'
import { useEffect, useState } from 'react'
import { CONTENT } from '@/lib/content'
import {
  COUNTRIES,
  SHOP_CURRENCY,
  approxKey,
  chargeAmounts,
  rateKind,
  formatAmount,
  formatLength,
  type Locale,
} from '@/lib/i18n'
import { variantLabel } from '@/lib/catalog'
import { useCatalog } from '@/components/CatalogProvider'
import { useStore } from '@/components/StoreProvider'
import { ItemsText } from '@/components/site/ItemsText'
import { PhotoBlank } from '@/components/site/PhotoBlank'
import { UnreadLine } from '@/components/site/UnreadLine'
import { RecentOrders, useRecentOrders } from '@/components/site/RecentOrders'
import { Select } from '@/components/site/Select'
import { servedOnline, totalNote } from '@/lib/checkout-delivery'
import { MANAGER_ORDER_UI } from '@/lib/manager-order'
import { cartGap } from '@/lib/catalog-snapshot'
import type { CheckoutItem, Quote } from '@/lib/checkout'
import {
  PROMO_MAX,
  cartQuotePause,
  goneRefusal,
  promoApply,
  promoInputCode,
  promoSwap,
  promoToCarry,
  promoView,
  rateRefusal,
  samePromo,
  waitFor,
} from '@/lib/checkout-pay'
import { quoteIssues, stockLeft } from '@/lib/checkout-items'

/**
 * Корзина.
 *
 * Считает на клиенте и мгновенно: количество меняет сумму без перезагрузки —
 * это требование брифа.
 *
 * Промокод — нет: своего списка кодов у витрины нет, действует ли код и какая
 * по нему скидка, знает только админка. Применённый код корзина проверяет её
 * расчётом (`/api/checkout/quote` без доставки) и пишет под полем то, что он
 * ответил: «применён» и скидку, «принят — скидка появится, когда выберете
 * доставку» или причину отказа (lib/checkout-pay, `promoView`). Раньше корзина
 * знала два демонстрационных кода и сама давала по ним скидку, которой
 * админка не признавала, а настоящий код из админки отвергала (аудит A-09).
 *
 * Доставку корзина не считает и не обещает. Её цену, бесплатный порог и способ
 * знает только админка, и считает она по городу из подсказки СДЭК, а город
 * спрашивают на оформлении. Своя цифра здесь была бы выдумкой: раньше корзина
 * брала 450 ₽ «курьером» и вписывала их в «Итого», хотя города никто не
 * называл. Поэтому в строке доставки — «рассчитаем при оформлении», а итог
 * подписан как итог без доставки. В страну, куда заказ пока принимает
 * менеджер (`servedOnline`), так и написано — «через менеджера».
 *
 * Цены позиций — в валюте витрины, а не в рублях — со знаком «≈»: это пересчёт
 * по курсу витрины. Сводка справа — в рублях, как спишет банк, а под итогом —
 * справочная сумма в валюте витрины и что пересчитает рубли банк покупателя
 * (аудит A-16, B-03).
 *
 * Код, набранный в поле без «Применить», применяется при переходе к
 * оформлению (`promoToCarry`): раньше он пропадал молча. Второй код поверх
 * действующего молча его не вытесняет: на заказ один промокод, и корзина так
 * и говорит, предлагая заменить или оставить (пачка 16, `promoSwap`).
 *
 * Остаток знает только админка, поэтому корзина спрашивает её расчёт и без
 * промокода (пачка 16): 99 шт. при остатке 25 раньше молча доезжали до
 * оформления, а там отказ прятался за «доставку рассчитать не удалось».
 * Теперь над кнопкой — «нет в наличии: … (осталось 25 шт.)». Суммы корзина
 * по-прежнему считает сама и сразу; расчёт идёт в фоне после паузы.
 */

export function CartView({ lang }: { lang: Locale }) {
  const t = CONTENT[lang]
  // Тексты промокода общие с оформлением: причины отказа, «Считаем…», сбой.
  const co = t.checkout
  const { products, ok, complete } = useCatalog()
  const { cart, setQty, remove, add, promo, applyPromo, clearPromo, price, currency, country, setCountry, ready, rates } =
    useStore()
  // Удаление обратимо: диалог подтверждения на каждый товар раздражает,
  // а необратимое удаление в один клик — потерянный заказ.
  // `name` — у строки, чья карточка не загрузилась: «Вернуть» возвращает её с
  // прежним названием, а не со slug-ом (пачка 9а+++).
  const [undo, setUndo] = useState<{ id: string; variant: string; qty: number; name?: string } | null>(null)
  /*
    Поле промокода — как на оформлении: в нём применённый код, а набирают в
    нём следующий. Сменился применённый (прочитано хранилище, «Применить»,
    «Убрать», другая вкладка) — поле показывает его. Подстройка в отрисовке.
    Раньше поле пустело после «Применить», а пустое «Применить» снимает код:
    второй клик или Enter молча снимали только что применённый (П3, З-2).
  */
  const [code, setCode] = useState(promo ?? '')
  const [codeShown, setCodeShown] = useState(promo ?? '')
  if (codeShown !== (promo ?? '')) {
    setCodeShown(promo ?? '')
    setCode(promo ?? '')
  }
  /*
    Ответ расчёта админки на промокод — с телом запроса (`key`) и кодом, на
    которые он ответ. Скидка верна только для той корзины, о которой
    спрашивали; что сказать о самом коде, видно и по прежнему расчёту на этот
    код, пока считается новый (`promoView`). `wait` — расчёт не удался из-за
    «слишком много запросов» (429): через сколько секунд повторить. `gone` —
    ручка ответила «сняты с продажи» (422 `unavailable`): какие позиции.
  */
  const [promoCheck, setPromoCheck] = useState<{
    key: string
    promo: string
    quote: Quote | null
    failed: boolean
    wait?: number
    gone?: string[]
  } | null>(null)
  // Повтор проверки после сбоя: смена числа заново отправляет тот же запрос.
  const [promoTry, setPromoTry] = useState(0)
  /** «Применить» с другим кодом поверх действующего: код из поля и действующий (пачка 16). */
  const [swapAsk, setSwapAsk] = useState<{ next: string; current: string } | null>(null)
  // Свежие заказы этого браузера — для пустой корзины: «Назад» из банка
  // приводит сюда уже без корзины, и путь к заказу должен быть на виду.
  const recent = useRecentOrders()

  useEffect(() => {
    if (!undo) return
    const id = setTimeout(() => setUndo(null), 7000)
    return () => clearTimeout(id)
  }, [undo])

  const lines = cart
    .map((l) => {
      const product = products.find((p) => p.id === l.id)
      if (!product) return null
      // Имя `variant` в строке корзины — это артикул; подпись варианта —
      // отдельным полем, иначе строковый ключ потерялся бы. В подписи только
      // указанное в админке: «микс 8–14 мм», а не «микс 8–14 мм · —».
      const info = product.variants.find((v) => v.sku === l.variant)
      const label = info ? variantLabel(formatLength(info.length, lang), info.curl) : l.variant
      return { ...l, product, label }
    })
    .filter((l): l is NonNullable<typeof l> => l !== null)
  // Строки, чьих карточек нет в каталоге: они не загрузились (аудит E-05) —
  // и видны заглушкой с «Убрать» (пачка 9а++). Раньше их не рисовали вовсе,
  // и одна стабильно сломанная карточка оставляла строку, которую нельзя ни
  // увидеть, ни убрать.
  const unreadLines = cart.filter((l) => !products.some((p) => p.id === l.id))
  const dropUnread = (l: (typeof cart)[number]) => {
    setUndo({ id: l.id, variant: l.variant, qty: l.qty, name: l.name })
    remove(l.id, l.variant)
  }
  // «Обновить страницу» — перезагрузка: макет со снимком каталога при мягком
  // переходе не перерисовывается, а страница корзины — динамическая
  // (app/[lang]/cart), и перезагрузка читает каталог заново.
  const reload = () => window.location.reload()
  // Каталог неполный, и части строк нечего показать (аудит E-05): строки целы
  // в хранилище и вернутся с полным каталогом — так и говорим над списком.
  const gap = cartGap(cart.length, lines.length, complete)

  const subtotal = lines.reduce((s, l) => s + l.product.price * l.qty, 0)

  // Тело расчёта — оно же его ключ: позиции и код, если он есть, без доставки.
  // Строка, а не объект: эффект ниже зависит от её значения. Без кода расчёт
  // нужен ради остатка (пачка 16).
  const checkItems = lines.map((l): CheckoutItem => ({ slug: l.product.slug, sku: l.variant, qty: l.qty }))
  const promoRequest = lines.length
    ? JSON.stringify({
        items: checkItems,
        ...(promo ? { promoCode: promo } : {}),
        // Позиции ручка сверяет с каталогом языка страницы (пачка 9а+).
        lang,
      })
    : ''

  useEffect(() => {
    if (!promoRequest) return
    const asked = (JSON.parse(promoRequest) as { promoCode?: string }).promoCode ?? ''
    const ctrl = new AbortController()
    // После паузы, как на оформлении: «+» три раза подряд — один расчёт. Без
    // кода пауза длиннее: расчёт только ради остатка, а лимит по IP общий с
    // оформлением (`cartQuotePause`).
    const id = setTimeout(() => {
      // Сбой — без прежнего ответа на другой код; на этот же — с ним.
      // `wait` — отказ 429: «повторите через N с», а не «магазин не ответил»;
      // `gone` — 422 «сняты с продажи»: «уберите их», а не «повторите».
      const failed = (refusal: { wait?: number; gone?: string[] } = {}) =>
        setPromoCheck((prev) => ({
          key: promoRequest,
          promo: asked,
          quote: prev && samePromo(prev.promo, asked) ? prev.quote : null,
          failed: true,
          ...(refusal.wait ? { wait: refusal.wait } : {}),
          ...(refusal.gone ? { gone: refusal.gone } : {}),
        }))
      fetch('/api/checkout/quote', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: promoRequest,
        signal: ctrl.signal,
      })
        .then(async (res) => {
          const payload: unknown = await res.json().catch(() => null)
          if (ctrl.signal.aborted) return
          const data = res.ok ? (payload as { data?: Quote } | null)?.data : undefined
          if (data) setPromoCheck({ key: promoRequest, promo: asked, quote: data, failed: false })
          else failed({ wait: rateRefusal(payload), gone: goneRefusal(payload) })
        })
        .catch(() => {
          // Отмена прежнего запроса — не сбой: его ответ уже не нужен.
          if (!ctrl.signal.aborted) failed()
        })
    }, cartQuotePause(asked))
    return () => {
      clearTimeout(id)
      ctrl.abort()
    }
  }, [promoRequest, promoTry])

  // Расчёт на этот код — свежий или прежний; свежий — ровно на эту корзину.
  // Расчёт на эту корзину не удался — так и говорим, прежний ответ не в счёт.
  const promoFor = promo && promoCheck && samePromo(promoCheck.promo, promo) ? promoCheck : null
  const promoFresh = promoFor !== null && promoFor.key === promoRequest
  const promoFailed = promoFresh && promoFor.failed
  const view = promoView({
    applied: promo ?? '',
    quote: promoFailed ? null : (promoFor?.quote ?? null),
    failed: promoFailed,
  })
  // Вопрос «заменить ли код» — пока в поле тот же второй код (пачка 16).
  const swapShown = swapAsk !== null && samePromo(code, swapAsk.next) && !samePromo(code, promo ?? '')
  /*
    Сверх остатка или снято с продажи — по расчёту ровно на эту корзину
    (пачка 16): «Нет в наличии: Ресницы (осталось 25 шт.)», как на оформлении.
    Сбой расчёта без кода молчит: оформление проверит снова.
  */
  const checked = promoCheck && promoCheck.key === promoRequest && !promoCheck.failed ? promoCheck.quote : null
  const shortage = checked && !checked.fulfillable ? quoteIssues(checked.issues, checkItems) : null
  const shortLeft = checked && shortage ? stockLeft(checked.issues, checkItems) : undefined
  /*
    Почему расчёт не удался. 422 — «сняты с продажи: <названия>», тем же
    текстом, что на оформлении (A-11): повтор не поможет, позицию надо
    убрать. 429 — «слишком много запросов, повторите через N с» (D-02).
    Остальное — «магазин не ответил».
  */
  const failedText: React.ReactNode = promoFor?.gone ? (
    promoFor.gone.length ? (
      <ItemsText template={co.errGoneItems} slugs={promoFor.gone} products={products} lang={lang} />
    ) : (
      co.errUnavailable
    )
  ) : promoFor?.wait ? (
    co.errRate.replace('{wait}', waitFor(promoFor.wait, co.wait))
  ) : (
    co.errQuote
  )
  // Скидку называет админка, и только на эту корзину. Пока она считается —
  // «Считаем…» в строке скидки и в итоге, а не прежняя цифра.
  const counting = view.kind === 'checking' || (view.kind === 'applied' && !promoFresh)
  const discount = view.kind === 'applied' && !counting ? view.discount : 0
  const total = subtotal - discount
  // Сводка — в рублях, как спишет банк; под итогом — справочно в валюте витрины.
  const rub = (value: number) => formatAmount(value, SHOP_CURRENCY, lang)
  const { charge, approx } = chargeAmounts(total, SHOP_CURRENCY, currency, lang, rates)
  // Под итогом: «банк спишет рубли» — только где оплата на сайте; в страну
  // через менеджера сумму и способ оплаты называет он (`totalNote`).
  const note = totalNote(country, currency !== SHOP_CURRENCY)

  /**
   * У позиции нет цены (в админке 0). Раньше корзина всё равно показывала
   * итог — в него попадала одна доставка, и покупатель видел «ИТОГО 9,78 $»
   * за три палетки. Это враньё, а не заглушка.
   *
   * Пока хотя бы у одной строки нет цены, суммы не показываются вовсе — ни
   * числом, ни рамкой «— ЦЕНА —»; почему — сказано строкой под кнопкой.
   * Положить такой товар в корзину сейчас нельзя (`admik-catalog`: без цены —
   * «нет в наличии»), строка остаётся только от прежних посещений.
   */
  const priceless = lines.some((l) => l.product.price <= 0)

  // До чтения localStorage не показываем ни пустую корзину, ни товары —
  // иначе на долю секунды мигнёт «корзина пуста» у того, у кого она полная.
  if (!ready) return <div className="wrap sec" style={{ minHeight: '50vh' }} />

  const undoStrip = undo ? (
    <p
      className="t-label mt-6 flex flex-wrap items-center gap-4 border-y border-[var(--color-rule)] py-4"
      role="status"
    >
      <span>{t.actions.removed}</span>
      <button
        type="button"
        className="lnk tap"
        onClick={() => {
          add(undo.id, undo.variant, undo.qty, undo.name)
          setUndo(null)
        }}
      >
        {t.actions.undo}
      </button>
    </p>
  ) : null

  if (!lines.length) {
    /* Строки в корзине есть, а каталога нет (админка не ответила) или он
       неполный, и ни одной из них в нём нет: развернуть артикул в товар нечем.
       Сказать «корзина пуста» значило бы соврать — и хуже того, человек решил
       бы, что заказ потерялся. Сами строки при этом целы и покажутся, как
       только каталог прочитается, а пока видны заглушками с «Убрать» и
       «Обновить страницу» рядом (пачка 9а++). */
    const lost = gap === 'lost' || unreadLines.length > 0
    // Свежий заказ есть — главная кнопка у него, а каталог — второй.
    // Каталог работает, не загрузились только эти карточки — не «каталог
    // недоступен» (М-3, пачка 9а+++).
    const partOnly = lost && ok
    // Свежий заказ — главная кнопка и тогда, когда в корзине остались одни
    // незагрузившиеся строки: так бывает сразу после «Оформить без них» и
    // «Назад» без bfcache (Н2, пачка 9а+++).
    const hasOrder = recent.length > 0
    return (
      <section className="wrap sec-tall">
        <h1 className="t-h2">{t.cart.title}</h1>
        {undoStrip}
        {hasOrder ? <RecentOrders lang={lang} orders={recent} /> : null}
        <p className={`t-lead t-muted ${hasOrder ? 'mt-10' : 'mt-6'}`}>{lost ? (partOnly ? t.cart.unreadOnly : t.catalog.offline) : t.cart.empty}</p>
        {lost && !partOnly ? <p className="t-label t-muted mt-3 max-w-sm">{t.catalog.offlineHint}</p> : null}
        {unreadLines.length ? (
          <>
            <ul className="mt-8 max-w-2xl">
              {unreadLines.map((l) => (
                <UnreadLine
                  key={`${l.id}-${l.variant}`}
                  line={l}
                  note={t.cart.unread}
                  removeLabel={t.cart.remove}
                  onRemove={() => dropUnread(l)}
                />
              ))}
            </ul>
            <button type="button" className="lnk tap t-label mt-4 inline-block" onClick={reload}>
              {t.cart.refresh}
            </button>
          </>
        ) : null}
        <div>
          <Link href={`/${lang}/catalog`} className={`btn btn-wide mt-8${hasOrder ? ' btn-ghost' : ''}`}>
            {t.cart.toShop}
          </Link>
        </div>
      </section>
    )
  }

  return (
    <section className="wrap sec">
      <h1 className="t-h2">{t.cart.title}</h1>

      {undoStrip}
      {gap === 'unread' ? (
        <div className="mt-6 max-w-xl" role="status">
          <p className="t-label">{t.cart.partial}</p>
          <button type="button" className="lnk tap t-label mt-2" onClick={reload}>
            {t.cart.refresh}
          </button>
        </div>
      ) : null}

      {/* До lg — одна колонка `grid-cols-1`, то есть minmax(0, 1fr): иначе
          колонка росла по самому широкому содержимому, и поле промокода в
          арабском шрифте раздвигало страницу на 390 до 522 px. */}
      <div className="mt-10 grid grid-cols-1 gap-12 lg:grid-cols-12 lg:gap-[var(--col-gap)]">
        {/* Список товаров */}
        <ul className="lg:col-span-7">
          {lines.map((l) => (
            <li
              key={`${l.id}-${l.variant}`}
              className="grid grid-cols-[88px_1fr] gap-4 border-t border-[var(--color-rule)] py-6 sm:grid-cols-[112px_1fr] sm:gap-6"
            >
              <Link
                href={`/${lang}/product/${l.product.slug}`}
                className="tile aspect-square"
                // У заглушки подписи нет: без названия ссылка была бы безымянной.
                aria-label={l.product.images[0] ? undefined : l.product.name[lang]}
              >
                {/* Товар без фото — заглушка, как на оформлении: `<img>` без
                    адреса браузер рисует значком битой картинки. */}
                {l.product.images[0] ? (
                  <Image
                    src={l.product.images[0]}
                    alt={l.product.name[lang]}
                    width={300}
                    height={300}
                    sizes="112px"
                  />
                ) : (
                  <PhotoBlank compact />
                )}
              </Link>

              <div className="flex flex-col gap-3">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="t-label">
                      <Link href={`/${lang}/product/${l.product.slug}`} className="lnk">
                        {l.product.name[lang]}
                      </Link>
                    </h2>
                    {l.label ? <p className="t-label t-muted pt-1">{l.label}</p> : null}
                  </div>
                  <p className="t-price whitespace-nowrap">{price(l.product.price * l.qty)}</p>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center border border-[var(--color-rule)]">
                    <button
                      type="button"
                      className="t-nav h-10 w-10"
                      onClick={() => setQty(l.id, l.variant, l.qty - 1)}
                      aria-label={`${t.cart.qty} −`}
                    >
                      −
                    </button>
                    <span className="t-price w-8 text-center" aria-live="polite">
                      {l.qty}
                    </span>
                    <button
                      type="button"
                      className="t-nav h-10 w-10"
                      onClick={() => setQty(l.id, l.variant, l.qty + 1)}
                      aria-label={`${t.cart.qty} +`}
                    >
                      +
                    </button>
                  </div>
                  <button
                    type="button"
                    className="lnk tap t-label t-muted"
                    onClick={() => {
                      setUndo({ id: l.id, variant: l.variant, qty: l.qty })
                      remove(l.id, l.variant)
                    }}
                  >
                    {t.cart.remove}
                  </button>
                </div>
              </div>
            </li>
          ))}
          {/* Не загрузились — заглушкой, с «Убрать»: в сумму не входят. */}
          {unreadLines.map((l) => (
            <UnreadLine
              key={`unread-${l.id}-${l.variant}`}
              line={l}
              note={t.cart.unread}
              removeLabel={t.cart.remove}
              onRemove={() => dropUnread(l)}
            />
          ))}
        </ul>

        {/* Итоги. Липнут на десктопе: длинный список не должен уводить сумму
            за пределы экрана. На мобиле — обычным потоком внизу. */}
        <aside className="lg:col-span-5 lg:sticky lg:top-28 lg:self-start">
          <div className="border-t border-[var(--color-ink)] pt-6">
            {/* Страна: от неё валюта и зона доставки. Способ доставки
                выбирают на оформлении — там же, где город. В подписи — одно
                название, как в подвале: валюту можно сменить в шапке, и
                «Россия · RUB» рядом с ценами в AED читалось противоречием (П3, З-5). */}
            <Select
              label={t.cart.country}
              block
              boxed
              value={country}
              onChange={setCountry}
              options={COUNTRIES.map((c) => ({ value: c.code, label: c.name[lang] }))}
            />

            {/* Промокод: любой код уходит в расчёт админки, она и отвечает,
                действует ли он (см. `promoView`). Поле после «Применить»
                держит код (`promoApply`), а ответ встаёт строкой под ним.
                «Применить» на поле, которое стёр покупатель, снимает код —
                как на оформлении; раньше здесь писалось «Такого промокода
                нет», и строкой ниже стояло «QA150 · Промокод применён». */}
            <form
              className="mt-6"
              onSubmit={(e) => {
                e.preventDefault()
                // Второй код поверх действующего — спросить, а не вытеснить молча.
                const current = promoSwap(code, promo ?? '', view)
                if (current) {
                  setSwapAsk({ next: promoInputCode(code), current })
                  return
                }
                setSwapAsk(null)
                const next = promoApply(code)
                applyPromo(next.promo ?? '')
                setCode(next.field)
              }}
            >
              <label className="t-label t-muted" htmlFor="promo">
                {t.cart.promo}
              </label>
              <div className="mt-2 flex gap-px">
                {/* Длиннее кода в админке не бывает (`PROMO_MAX`): больше не
                    наберёшь, а не обрежется молча при отправке. */}
                <input
                  id="promo"
                  value={code}
                  maxLength={PROMO_MAX}
                  onChange={(e) => setCode(e.target.value)}
                  className="t-nav min-w-0 flex-1 border border-[var(--color-rule)] bg-transparent px-3 py-3 uppercase"
                />
                {/* Кнопка не гаснет на пустом поле — как и у подписки:
                    погашенная кнопка встречает человека серым прямоугольником
                    и читается сломанной. */}
                <button type="submit" className="btn px-5">
                  {t.cart.promoApply}
                </button>
              </div>
              {swapShown ? (
                <div className="t-label pt-2" role="status">
                  <p>{t.cart.promoOne.replace('{code}', swapAsk.current)}</p>
                  <p className="flex flex-wrap gap-x-4">
                    <button
                      type="button"
                      className="lnk tap-sm t-label"
                      onClick={() => {
                        applyPromo(swapAsk.next)
                        setSwapAsk(null)
                      }}
                    >
                      {t.cart.promoSwap.replace('{code}', swapAsk.next)}
                    </button>
                    <button
                      type="button"
                      className="lnk tap-sm t-label t-muted"
                      onClick={() => {
                        setCode(promo ?? '')
                        setSwapAsk(null)
                      }}
                    >
                      {t.cart.promoKeep.replace('{code}', swapAsk.current)}
                    </button>
                  </p>
                </div>
              ) : null}
              {view.kind !== 'none' ? (
                <p className="t-label pt-2 flex flex-wrap items-center gap-x-2 gap-y-1" aria-live="polite">
                  {/* Цветная плашка — только у применённого кода: у отвергнутого
                      она читалась бы скидкой, которой нет. */}
                  <span
                    className={`badge${view.kind === 'applied' ? ' badge-sale' : ' border border-[var(--color-rule)]'}`}
                  >
                    {view.kind === 'applied' ? view.code : promo}
                  </span>
                  <span style={view.kind === 'refused' ? { color: 'var(--color-sale)' } : undefined}>
                    {view.kind === 'applied'
                      ? t.cart.promoOk
                      : view.kind === 'freeLater'
                        ? // Доставку корзина не считает: «после выбора города» (A-08 Б).
                          t.cart.promoFreeLater
                        : view.kind === 'noEffect'
                          ? t.cart.promoNoEffect
                          : view.kind === 'later'
                            ? t.cart.promoLater
                            : view.kind === 'refused'
                              ? view.reason
                                ? co.promoReasons[view.reason]
                                : co.errPromo
                              : view.kind === 'failed'
                                ? failedText
                                : co.recalc}
                  </span>
                  {/* Кнопки строки — тем же набором, что текст рядом: без
                      `t-label` кнопка не наследует прописные, и «Убрать»
                      стояло строчными посреди капители. Повтора у «сняты
                      с продажи» нет: позицию убирают, и проверка идёт
                      заново сама — на новую корзину. */}
                  {view.kind === 'failed' && !promoFor?.gone ? (
                    <button
                      type="button"
                      className="lnk t-label"
                      onClick={() => {
                        // Пока считаем заново — «Считаем…», а не тот же сбой.
                        setPromoCheck((prev) => prev && { ...prev, key: '', failed: false })
                        setPromoTry((n) => n + 1)
                      }}
                    >
                      {co.status.retry}
                    </button>
                  ) : null}
                  <button type="button" className="lnk t-label t-muted" onClick={clearPromo}>
                    {t.cart.remove}
                  </button>
                </p>
              ) : null}
            </form>

            {/* Суммы — в рублях: в них магазин принимает оплату. */}
            <dl className="mt-8 flex flex-col gap-2">
              {priceless ? null : <Row label={t.cart.subtotal} value={rub(subtotal)} />}
              {priceless ? null : counting ? (
                <Row label={t.cart.promo} value={co.recalc} />
              ) : discount > 0 ? (
                <Row label={t.cart.promo} value={`− ${rub(discount)}`} accent />
              ) : null}
              <Row
                label={t.cart.shipping}
                value={servedOnline(country) ? t.cart.shippingLater : t.cart.shippingManual}
              />
            </dl>

            {priceless ? null : (
              <>
                <hr className="hr my-5" />
                <div className="flex items-baseline justify-between">
                  <span className="t-h3">{t.cart.totalNoShipping}</span>
                  <span className="t-h3" aria-live="polite">
                    {counting ? co.recalc : charge}
                  </span>
                </div>
              </>
            )}
            {/* Незагрузившиеся строки в сумму не входят — так и сказано. */}
            {unreadLines.length && !priceless ? (
              <p className="t-label t-muted pt-2 text-end">{t.cart.partialTotal}</p>
            ) : null}
            {/* Цены на витрине не в рублях: итог выше — рубли, которые спишет
                банк, здесь — та же сумма справочно, и кто пересчитает рубли. */}
            {approx && !priceless && !counting ? (
              <p className="t-label t-muted pt-2 text-end">{co[approxKey(rateKind(currency, rates))].replace('{sum}', approx)}</p>
            ) : null}
            {note === 'manager' ? (
              <p className="t-label t-muted pt-2">{co.managerNote}</p>
            ) : note === 'bank' ? (
              <p className="t-label t-muted pt-2">{co.currencyNote.replace('{cur}', currency)}</p>
            ) : null}

            {/* Столько нет в наличии или снято — до оформления (пачка 16). */}
            {shortage && (shortage.stock.length || shortage.gone.length) ? (
              <p className="t-label pt-4" role="status" style={{ color: 'var(--color-sale)' }}>
                {shortage.stock.length ? (
                  <ItemsText
                    template={co.errStockItems}
                    slugs={shortage.stock}
                    products={products}
                    lang={lang}
                    left={shortLeft}
                    leftNote={co.stockLeft}
                  />
                ) : null}
                {shortage.stock.length && shortage.gone.length ? ' ' : null}
                {shortage.gone.length ? (
                  <ItemsText template={co.errGoneItems} slugs={shortage.gone} products={products} lang={lang} />
                ) : null}
              </p>
            ) : null}

            {/* Оформление — ссылка, а не кнопка: это переход на страницу, и
                он обязан работать по Ctrl+клику и в новой вкладке.

                Пустая цена в каталоге больше не закрывает оформление. Цены,
                скидку и доставку считает админка (`/cart/quote`), и её расчёт
                не зависит от того, проставлен ли тестовый прайс витрины;
                не считается только итог в этой колонке — о чём и сказано
                строкой ниже. */}
            <Link
              href={`/${lang}/checkout`}
              className="btn mt-6 block w-full text-center"
              onClick={() => {
                // Код набран, а «Применить» не нажато — применяем при переходе:
                // на оформлении он будет в поле и в расчёте, с ответом админки.
                // Действующий код набранный не вытесняет (пачка 16, ревью).
                const carry = promoToCarry(code, promo, view)
                if (carry) applyPromo(carry)
              }}
            >
              {/* В страну через менеджера заявка, а не заказ: кнопка так и подписана. */}
              {servedOnline(country) ? t.cart.checkout : MANAGER_ORDER_UI[lang].offerButton}
            </Link>
            {priceless ? (
              <p className="t-label t-muted pt-3">{t.cart.pricePending}</p>
            ) : null}
          </div>
        </aside>
      </div>
    </section>
  )
}

function Row({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="t-label t-muted">{label}</dt>
      <dd className="t-price" style={accent ? { color: 'var(--color-sale)' } : undefined}>
        {value}
      </dd>
    </div>
  )
}
