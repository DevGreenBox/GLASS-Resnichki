'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { CONTENT, providerText } from '@/lib/content'
import { COUNTRIES, formatAmount, formatLength, formatPrice, type Locale } from '@/lib/i18n'
import { PRODUCTS } from '@/lib/catalog'
import { useStore } from '@/components/StoreProvider'
import { Choice } from '@/components/site/Choice'
import { PaymentChoice } from '@/components/site/PaymentChoice'
import { PhotoBlank } from '@/components/site/PhotoBlank'
import { saveOrder } from '@/lib/orders-store'
import {
  NO_PROVIDERS,
  canChooseProvider,
  isApiError,
  validEmail,
  validName,
  validPhone,
  type ApiErrorCode,
  type CdekCity,
  type CdekPvz,
  type CheckoutItem,
  type DeliveryChoice,
  type DeliveryType,
  type OrderCreated,
  type PaymentProviders,
  type Quote,
} from '@/lib/checkout'
import {
  CITY_MIN,
  cityProblem,
  cityState,
  deliveryChoice,
  deliveryLine,
  quoteBody,
  totalHasDelivery,
  type CityHints,
  type DeliveryForm,
} from '@/lib/checkout-delivery'

/**
 * Оформление заказа.
 *
 * Главное правило страницы: витрина не считает деньги. Итог, скидку и
 * стоимость доставки возвращает админка на `/cart/quote`, и показывается ровно
 * то, что она вернула (anti-tamper, docs/21 §0). Поэтому суммы появляются не
 * сразу, а после ответа сервера, и пересчитываются при каждом изменении
 * выбора: город, способ доставки, пункт выдачи, промокод.
 *
 * Корзина рядом считает те же позиции сама и по тестовому прайсу из
 * `lib/catalog.ts`. Расхождение между корзиной и оформлением — не ошибка
 * вёрстки: правдой является серверный расчёт, и именно он стоит в итоге.
 *
 * Кнопка не гаснет на незаполненной форме — тем же решением, что у подписки и
 * промокода: погашенная кнопка читается сломанной, а нажатие покажет словами,
 * чего не хватает.
 */

type Delivery = DeliveryType
type City = { name: string; code: number | null }

export function CheckoutView({
  lang,
  online = false,
  providers = NO_PROVIDERS,
}: {
  lang: Locale
  online?: boolean
  /** Способы онлайн-оплаты из админки; читаются, только когда `online`. */
  providers?: PaymentProviders
}) {
  const t = CONTENT[lang]
  const c = t.checkout
  const router = useRouter()
  const { cart, promo, applyPromo, clearPromo, currency, country, ready, clear } = useStore()

  /* ─── Что заказываем ──────────────────────────────────────────────────── */

  // Позиции считаются от `cart` (состояния хранилища), а не от производного
  // списка: иначе ссылка на массив менялась бы каждую перерисовку и пересчёт
  // корзины на сервере уходил бы в бесконечный круг.
  const items = useMemo<CheckoutItem[]>(
    () =>
      cart
        .map((l) => {
          const product = PRODUCTS.find((p) => p.id === l.id)
          return product ? { slug: product.slug, sku: l.variant, qty: l.qty } : null
        })
        .filter((i): i is CheckoutItem => i !== null),
    [cart],
  )

  const rows = cart
    .map((l) => {
      const product = PRODUCTS.find((p) => p.id === l.id)
      if (!product) return null
      const info = product.variants.find((v) => v.sku === l.variant)
      return { ...l, product, info }
    })
    .filter((l): l is NonNullable<typeof l> => l !== null)

  /* ─── Поля ────────────────────────────────────────────────────────────── */

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')
  const [comment, setComment] = useState('')
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const [submitted, setSubmitted] = useState(false)

  // Что везёт посылку, решает зона, а не корзина: у СДЭК есть курьер и пункт
  // выдачи, за пределами его зоны остаётся адрес. Та же логика, что в корзине.
  const cdek = (COUNTRIES.find((x) => x.code === country)?.shipping ?? 'post') === 'cdek'
  const [method, setMethod] = useState<Delivery>('courier')
  const delivery: Delivery = cdek ? method : 'courier'

  const [city, setCity] = useState<City>({ name: '', code: null })
  const [cityInput, setCityInput] = useState('')
  const [pvzCode, setPvzCode] = useState('')

  /*
    Ответы СДЭК храним вместе с тем, на что они отвечают: подсказки — с
    запросом, пункты выдачи — с кодом города. Иначе после смены города на
    экране ещё секунду стоит список пунктов предыдущего, и выбрать можно пункт
    в другом городе. Отсюда и `null` как «ещё не спрашивали», и производные
    `suggestions`/`points` ниже: состояние не гасится, а просто не относится к
    делу, пока не пришёл свежий ответ.
  */
  const [cityHints, setCityHints] = useState<CityHints>({ q: '', country: '', items: [], failed: false })
  // Повтор упавших подсказок: смена числа заново запускает поиск того же текста.
  const [hintsTry, setHintsTry] = useState(0)
  const [pvzData, setPvzData] = useState<{ city: number; points: CdekPvz[]; failed: boolean } | null>(
    null,
  )

  const cityQuery = cityInput.trim()
  // Подсказки ищутся в стране покупателя: «Минск» у белоруса — столица, а не
  // посёлок под Красноярском. Вне зоны СДЭК страну не передаём — там поиск
  // прежний, по России.
  const hintCountry = cdek ? country : ''
  const cityNow = cityState({ query: cityQuery, country: hintCountry, cityCode: city.code, hints: cityHints })
  const suggestions = cityNow === 'pick' ? cityHints.items : []
  const pvzFresh = city.code !== null && pvzData?.city === city.code ? pvzData : null
  const points = delivery === 'pvz' ? (pvzFresh?.points ?? []) : []
  const pvzLoading = delivery === 'pvz' && city.code !== null && pvzFresh === null

  // Промокод применяется кнопкой, а не по каждой букве: иначе сервер считал бы
  // корзину на каждый введённый символ и отвечал «такого кода нет» на половине.
  const [promoInput, setPromoInput] = useState(promo ?? '')
  const [appliedPromo, setAppliedPromo] = useState(promo ?? '')

  // Способ онлайн-оплаты. Выбор показывается, когда магазин предлагает два и
  // больше; отмечен заранее тот, что админка назвала способом по умолчанию.
  // Без выбора способ в заказ не уходит — его решает админка.
  const choosePay = online && canChooseProvider(providers)
  const [provider, setProvider] = useState(providers.default ?? providers.providers[0] ?? '')
  const onlyPay =
    online && providers.providers.length === 1 ? providerText(lang, providers.providers[0]) : null

  /* ─── Серверный расчёт ────────────────────────────────────────────────── */

  // Расчёт хранится с телом запроса, на который он ответ (`key`): см. `fresh`.
  const [quoteState, setQuoteState] = useState<{ key: string; data: Quote } | null>(null)
  const [quoteError, setQuoteError] = useState<ApiErrorCode | null>(null)
  const [badSlugs, setBadSlugs] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [sendError, setSendError] = useState<ApiErrorCode | null>(null)

  // Доставку отправляем в расчёт только когда она определена: город выбран из
  // подсказки (есть код СДЭК), а для пункта выдачи выбран и пункт. Буквы в
  // поле городом не считаются — правило и причины в lib/checkout-delivery.
  const form: DeliveryForm = { type: delivery, cityCode: city.code, pvzCode }
  const choice: DeliveryChoice | null = deliveryChoice(form, city.name)
  // Строка, а не объект: эффект расчёта ниже зависит от её значения, и пока
  // покупатель печатает город, она не меняется — запрос не уходит.
  const quoteRequest = quoteBody({ items, promoCode: appliedPromo, form, cityName: city.name })

  /**
   * Ключ идемпотентности живёт на всю жизнь страницы.
   *
   * Он нужен ровно для того, чтобы второе нажатие (двойной клик, повтор после
   * обрыва связи) не создало второй заказ: по тому же ключу админка вернёт тот
   * же заказ, а не оформит новый. Поэтому ключ не меняется на повторной
   * отправке — обновляемый ключ не защищал бы ни от чего.
   *
   * Значение считается один раз, при первой отрисовке. В разметку оно не
   * попадает, поэтому серверная и браузерная отрисовки могут считать его
   * каждая своё — расхождения в разметке это не создаёт.
   */
  const [idempotencyKey] = useState(() =>
    typeof crypto !== 'undefined' ? crypto.randomUUID() : '',
  )

  useEffect(() => {
    // Пустая корзина рисует не форму, а ссылку в каталог — гасить расчёт не нужно.
    if (!items.length) return
    const ctrl = new AbortController()
    const id = setTimeout(() => {
      setBusy(true)
      fetch('/api/checkout/quote', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: quoteRequest,
        signal: ctrl.signal,
      })
        .then(async (res) => {
          const payload: unknown = await res.json().catch(() => null)
          // Выбор уже сменился — ответ на старый не нужен, даже если успел
          // прийти. Отмена посреди чтения тела давала здесь `payload = null` и
          // ложное «Магазин не ответил» поверх живого расчёта.
          if (ctrl.signal.aborted) return
          const data = res.ok ? (payload as { data?: Quote } | null)?.data : undefined
          if (data) {
            setQuoteState({ key: quoteRequest, data })
            setQuoteError(null)
            setBadSlugs([])
          } else {
            setQuoteState(null)
            setQuoteError(isApiError(payload) ? payload.error : 'upstream')
            setBadSlugs(isApiError(payload) ? (payload.slugs ?? []) : [])
          }
        })
        .catch(() => {
          // Отмена предыдущего запроса — не ошибка: его результат уже не нужен.
          if (ctrl.signal.aborted) return
          setQuoteState(null)
          setQuoteError('upstream')
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setBusy(false)
        })
    }, 350)
    return () => {
      clearTimeout(id)
      ctrl.abort()
    }
  }, [items.length, quoteRequest])

  /* ─── Подсказки города ────────────────────────────────────────────────── */

  useEffect(() => {
    // Город уже выбран из списка или введено слишком мало — спрашивать нечего.
    if (city.code !== null || cityQuery.length < CITY_MIN) return
    const ctrl = new AbortController()
    const params = new URLSearchParams({ q: cityQuery })
    if (hintCountry) params.set('country', hintCountry)
    // Ищем после паузы в наборе, а не на каждую букву; набранное дальше
    // отменяет и ожидание, и запрос, который уже ушёл.
    const id = setTimeout(() => {
      fetch(`/api/delivery/cities?${params}`, { signal: ctrl.signal })
        .then(async (res) => {
          // Не-200 — это «не загрузилось», а не «города нет»: без подсказки
          // заказ не оформить, и врать покупателю, что города нет, нельзя.
          const list = res.ok ? (((await res.json()) as { data?: CdekCity[] }).data ?? null) : null
          // Ответ на прежний текст новый не перетирает: тот уже отменён.
          if (ctrl.signal.aborted) return
          setCityHints({ q: cityQuery, country: hintCountry, items: list ?? [], failed: list === null })
        })
        .catch(() => {
          if (ctrl.signal.aborted) return
          setCityHints({ q: cityQuery, country: hintCountry, items: [], failed: true })
        })
    }, 400)
    return () => {
      clearTimeout(id)
      ctrl.abort()
    }
  }, [cityQuery, city.code, hintCountry, hintsTry])

  /* ─── Пункты выдачи ──────────────────────────────────────────────────── */

  useEffect(() => {
    const code = city.code
    if (delivery !== 'pvz' || code === null) return
    const ctrl = new AbortController()
    fetch(`/api/delivery/pvz?city_code=${code}`, { signal: ctrl.signal })
      .then(async (res) => {
        const list = res.ok ? ((await res.json()) as { data: CdekPvz[] }).data : []
        setPvzData({ city: code, points: list, failed: !res.ok })
      })
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        // Пустой список и несработавший запрос — разные вещи: в первом случае
        // пунктов нет, во втором мы просто не знаем.
        setPvzData({ city: code, points: [], failed: true })
      })
    return () => ctrl.abort()
  }, [delivery, city.code])

  /* ─── Деньги ─────────────────────────────────────────────────────────── */

  /*
    Последний пришедший расчёт и расчёт ровно на текущий выбор — не одно и то
    же. Пока покупатель меняет город, на экране ещё прежний ответ: по нему
    можно показать товары и скидку, но не доставку и не итог — иначе сразу
    после выбора города мелькнуло бы «Бесплатно» из расчёта без доставки, а
    после правки названия в «Итого» осталась бы доставка в прежний город.
  */
  const quote = quoteState?.data ?? null
  const fresh = quoteState !== null && quoteState.key === quoteRequest ? quoteState.data : null
  const line = deliveryLine(form, fresh)

  /**
   * Суммы приходят в валюте магазина (рубль). Витрина мультивалютная, поэтому
   * рублёвые показываем в выбранной валюте по курсу витрины — так же, как
   * цены каталога. Если магазин однажды начнёт считать в другой валюте,
   * пересчитывать её нечем и незачем: показываем как есть.
   */
  const money = (value: number) =>
    quote && quote.currency !== 'RUB'
      ? formatAmount(value, quote.currency, lang)
      : formatPrice(value, currency, lang)

  /*
    «Доставку рассчитать не удалось» — только когда её и просили рассчитать.
    Пока город не выбран из списка, доставка в расчёт не уходит вовсе, и
    неудачей это называть нельзя: в строке доставки стоит «рассчитаем после
    выбора города из списка».
  */
  const deliveryUnknown = line.kind === 'unknown'
  const blocked = fresh !== null && (!fresh.fulfillable || deliveryUnknown)

  /* ─── Проверка полей ─────────────────────────────────────────────────── */

  // Город — только из подсказки: вписанный руками СДЭК угадывает сам, и
  // одноимённых у него десятки. Почему именно не так — пишем под полем.
  const cityIssue = cityProblem(cityNow)
  const fieldErrors: Record<string, string> = {
    name: validName(name) ? '' : c.badName,
    email: validEmail(email) ? '' : c.badEmail,
    phone: validPhone(phone) ? '' : c.badPhone,
    city: cityIssue ? c[cityIssue.text] : '',
    address: delivery === 'courier' && !address.trim() ? c.badAddress : '',
    // Пока город не выбран, пунктов на экране нет, и просить пункт рано:
    // ошибку и фокус забирает поле «Город».
    pvz: delivery === 'pvz' && city.code !== null && !pvzCode ? c.badPvz : '',
  }
  const shows = (field: string) => (submitted || touched[field] ? fieldErrors[field] : '')
  const blur = (field: string) => () => setTouched((prev) => ({ ...prev, [field]: true }))

  const errorText = (code: ApiErrorCode | null): string => {
    switch (code) {
      case null:
        return ''
      case 'no-stock':
        return c.errStock
      case 'invalid':
      case 'bad-request':
        return c.errInvalid
      case 'unavailable': {
        const names = badSlugs
          .map((slug) => PRODUCTS.find((p) => p.slug === slug)?.name[lang] ?? slug)
          .join(', ')
        return names ? `${c.errUnavailable}: ${names}` : c.errUnavailable
      }
      case 'not-configured':
        return c.errOff
      default:
        return c.errNetwork
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setSubmitted(true)
    setSendError(null)

    const bad = Object.entries(fieldErrors).find(([, message]) => message)
    if (bad) {
      document.getElementById(`co-${bad[0]}`)?.focus()
      return
    }
    // Нечего отправлять, пока сервер не подтвердил состав и суммы — именно
    // этого выбора, а не прежнего: на экране в это время «Считаем…».
    if (!fresh || !choice || blocked) return

    setSending(true)
    try {
      const res = await fetch('/api/checkout/order', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        },
        body: JSON.stringify({
          items,
          customer: { name, email, phone },
          delivery: {
            ...choice,
            address: delivery === 'courier' ? address.trim() : undefined,
          },
          ...(appliedPromo ? { promoCode: appliedPromo } : {}),
          ...(comment.trim() ? { comment: comment.trim() } : {}),
          ...(choosePay && provider ? { paymentProvider: provider } : {}),
          lang,
        }),
      })
      const payload: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        setSendError(isApiError(payload) ? payload.error : 'upstream')
        setBadSlugs(isApiError(payload) ? (payload.slugs ?? []) : [])
        setSending(false)
        return
      }

      const order = (payload as { data: OrderCreated }).data
      // Токен — единственный ключ к статусу заказа, и выдаётся он один раз.
      saveOrder(order.number, order.accessToken)
      setSent(true)
      clear()
      if (order.paymentUrl) {
        // Онлайн-оплата: заказ создан, дальше покупателя ведёт эквайринг.
        // `assign`, а не присваивание `href`: то же самое для браузера, но
        // React Compiler считает запись в `window` из компонента ошибкой.
        window.location.assign(order.paymentUrl)
        return
      }
      router.push(`/${lang}/checkout/done?number=${encodeURIComponent(order.number)}`)
    } catch {
      setSendError('upstream')
      setSending(false)
    }
  }

  /* ─── Отрисовка ──────────────────────────────────────────────────────── */

  // До чтения localStorage не показываем ни форму, ни пустую корзину: иначе у
  // того, у кого корзина полная, мигнёт «корзина пуста».
  if (!ready) return <div className="wrap sec" style={{ minHeight: '50vh' }} />

  // Отправленный заказ уводит на страницу «заказ принят», и корзина к этому
  // моменту уже очищена: показывать её пустоту вместо перехода нельзя.
  if (sent) {
    return (
      <section className="wrap sec-tall">
        <p className="t-lead" aria-live="polite">
          {c.sending}
        </p>
      </section>
    )
  }

  if (!rows.length) {
    return (
      <section className="wrap sec-tall">
        <h1 className="t-h2">{c.title}</h1>
        <p className="t-lead t-muted mt-6">{t.cart.empty}</p>
        <Link href={`/${lang}/catalog`} className="btn btn-wide mt-8">
          {t.cart.toShop}
        </Link>
      </section>
    )
  }

  // Строка «Доставка»: без города из списка — ни цены, ни ошибки, а просьба
  // его выбрать (правило — в lib/checkout-delivery).
  const deliveryText = ((): string => {
    switch (line.kind) {
      case 'city':
        return c.deliveryWait
      case 'pvz':
        // Пунктов в городе нет или список не загрузился — выбирать не из
        // чего, почему — сказано в блоке пунктов слева.
        return pvzFresh && points.length === 0 ? '—' : c.pvzChoose
      case 'pending':
        return quoteError ? '—' : c.recalc
      case 'unknown':
        return c.deliveryUnknown
      case 'free':
        return t.cart.shippingFree
      case 'cost':
        return money(line.amount)
    }
  })()

  const notice = sendError
    ? errorText(sendError)
    : quoteError
      ? errorText(quoteError)
      : deliveryUnknown
        ? c.deliveryUnknown
        : blocked
          ? c.errStock
          : ''

  return (
    <section className="wrap sec">
      <h1 className="t-h2">{c.title}</h1>
      <p className="t-lead t-muted mt-4 max-w-xl">{c.lead}</p>
      <Link href={`/${lang}/cart`} className="lnk tap t-label t-muted mt-4 inline-block">
        {c.back}
      </Link>

      <form
        noValidate
        onSubmit={submit}
        className="mt-10 grid gap-12 lg:grid-cols-12 lg:gap-[var(--col-gap)]"
      >
        <div className="lg:col-span-7">
          {/* ─── Контакты ─── */}
          <fieldset>
            <legend className="t-h3">{c.contacts}</legend>
            <div className="mt-6 grid gap-6 sm:grid-cols-2">
              <Field
                id="co-name"
                label={c.name}
                value={name}
                onChange={setName}
                onBlur={blur('name')}
                error={shows('name')}
                autoComplete="name"
              />
              <Field
                id="co-phone"
                label={c.phone}
                hint={c.phoneHint}
                value={phone}
                onChange={setPhone}
                onBlur={blur('phone')}
                error={shows('phone')}
                type="tel"
                autoComplete="tel"
                placeholder="+7 900 000-00-00"
              />
              <div className="sm:col-span-2">
                <Field
                  id="co-email"
                  label={c.email}
                  hint={c.emailHint}
                  value={email}
                  onChange={setEmail}
                  onBlur={blur('email')}
                  error={shows('email')}
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                />
              </div>
            </div>
          </fieldset>

          {/* ─── Доставка ─── */}
          <fieldset className="mt-12 border-t border-[var(--color-rule)] pt-8">
            <legend className="t-h3">{c.delivery}</legend>

            {cdek ? (
              <div className="mt-6 flex flex-col gap-px">
                <Choice
                  name="co-method"
                  checked={delivery === 'courier'}
                  onChange={() => setMethod('courier')}
                  title={c.courier}
                />
                <Choice
                  name="co-method"
                  checked={delivery === 'pvz'}
                  onChange={() => setMethod('pvz')}
                  title={c.pvz}
                />
              </div>
            ) : (
              // Вне зоны СДЭК выбора нет: посылку везёт почта, и стоимость
              // подтверждает сервер — или честно говорит, что не смог.
              <p className="t-label t-muted mt-6">{t.cart.post}</p>
            )}

            {/* Город с подсказками СДЭК: вместе с названием приходит код, по
                которому считается доставка и находятся пункты выдачи. Без
                выбора из списка заказ не оформить — «такого города нет» и
                «список не загрузился» видны сразу, «выберите из списка» — как
                прочие ошибки формы, после ухода из поля. */}
            <div className="relative mt-8 max-w-md">
              <Field
                id="co-city"
                label={c.city}
                hint={c.cityHint}
                value={cityInput}
                onChange={(v) => {
                  // Любая правка снимает выбор: код был у выбранного названия,
                  // а не у того, что получилось теперь.
                  setCityInput(v)
                  setCity({ name: v, code: null })
                  setPvzCode('')
                }}
                onBlur={blur('city')}
                error={cityIssue?.now ? fieldErrors.city : shows('city')}
                autoComplete="address-level2"
              />
              {cityNow === 'failed' ? (
                <button
                  type="button"
                  className="lnk tap t-label mt-2"
                  onClick={() => {
                    // Прежний отказ убираем сразу: пока ищем заново, под полем
                    // не должна висеть та же ошибка.
                    setCityHints((prev) => ({ ...prev, q: '' }))
                    setHintsTry((n) => n + 1)
                  }}
                >
                  {c.status.retry}
                </button>
              ) : null}
              {suggestions.length ? (
                <ul className="pick-list" style={{ top: '4.5rem' }}>
                  {suggestions.map((item) => (
                    <li key={item.code}>
                      <button
                        type="button"
                        className="pick-opt t-nav w-full text-start"
                        // Фокус остаётся в поле: иначе нажатие на подсказку
                        // сначала уводит из него, и на миг краснеет
                        // «выберите город из списка» — ровно во время выбора.
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setCity({ name: item.name, code: item.code })
                          setCityInput(item.name)
                          setPvzCode('')
                        }}
                      >
                        {item.region ? `${item.name} · ${item.region}` : item.name}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>

            {delivery === 'courier' ? (
              <div className="mt-8 max-w-md">
                <Field
                  id="co-address"
                  label={c.address}
                  value={address}
                  onChange={setAddress}
                  onBlur={blur('address')}
                  error={shows('address')}
                  autoComplete="street-address"
                />
              </div>
            ) : (
              <div className="mt-8">
                <p className="t-label t-muted" id="co-pvz-label">
                  {c.pvzTitle}
                </p>
                {city.code === null ? (
                  <p className="t-nav mt-2">{c.pvzNoCity}</p>
                ) : pvzLoading ? (
                  <p className="t-nav mt-2" aria-live="polite">
                    {c.pvzLoading}
                  </p>
                ) : points.length === 0 ? (
                  <p className="t-nav mt-2">{pvzFresh?.failed ? c.errNetwork : c.pvzEmpty}</p>
                ) : (
                  <div
                    className="mt-2 flex max-h-72 flex-col gap-px overflow-y-auto"
                    role="group"
                    aria-labelledby="co-pvz-label"
                  >
                    {points.map((point) => (
                      <Choice
                        key={point.code}
                        name="co-pvz"
                        id={point.code === points[0].code ? 'co-pvz' : undefined}
                        checked={pvzCode === point.code}
                        onChange={() => {
                          setPvzCode(point.code)
                          setTouched((prev) => ({ ...prev, pvz: true }))
                        }}
                        title={point.address}
                        note={point.workTime ?? undefined}
                      />
                    ))}
                  </div>
                )}
                {shows('pvz') ? (
                  <p className="t-label pt-2" style={{ color: 'var(--color-sale)' }}>
                    {shows('pvz')}
                  </p>
                ) : null}
              </div>
            )}

            <div className="mt-8 max-w-md">
              <Field
                id="co-comment"
                label={c.comment}
                hint={c.commentHint}
                value={comment}
                onChange={setComment}
                textarea
              />
            </div>
          </fieldset>

          {/* ─── Оплата ─── */}
          <fieldset className="mt-12 border-t border-[var(--color-rule)] pt-8">
            <legend className="t-h3">{c.payment}</legend>
            {/* Онлайн или при получении — решает магазин настройкой. Чем платить
                онлайн, выбирает покупатель, но только когда есть из чего:
                радиокнопка из одного пункта обещала бы выбор, которого нет, —
                тогда способ просто назван. Списка нет вовсе (старая админка,
                модуль оплаты выключен) — пишем, как до выбора, без имени
                сервиса: какой откроется, решит админка. */}
            {choosePay ? (
              <>
                <PaymentChoice
                  lang={lang}
                  name="co-pay"
                  providers={providers.providers}
                  value={provider}
                  onChange={setProvider}
                  className="mt-6"
                  // Пока заказ уходит, способ уже в теле запроса: переключатель
                  // врал бы о том, куда уведут покупателя.
                  disabled={sending}
                />
                <p className="t-label t-muted mt-4 max-w-xl">{c.paymentNote}</p>
              </>
            ) : onlyPay ? (
              <>
                <p className="t-nav mt-4">{onlyPay.title}</p>
                <p className="t-label t-muted mt-2 max-w-xl">{`${onlyPay.note}. ${c.paymentNote}`}</p>
              </>
            ) : (
              <>
                <p className="t-nav mt-4">{online ? c.paymentOnline : c.paymentCod}</p>
                {online ? <p className="t-label t-muted mt-2 max-w-xl">{c.paymentOnlineNote}</p> : null}
              </>
            )}
          </fieldset>
        </div>

        {/* ─── Итоги ─── */}
        <aside className="lg:col-span-5 lg:sticky lg:top-28 lg:self-start">
          <div className="border-t border-[var(--color-ink)] pt-6">
            <h2 className="t-h3">{c.summary}</h2>

            <ul className="mt-6 flex flex-col">
              {rows.map((l) => (
                <li
                  key={`${l.id}-${l.variant}`}
                  className="grid grid-cols-[56px_1fr] items-start gap-4 border-b border-[var(--color-rule)] py-4"
                >
                  <span className="tile aspect-square">
                    {l.product.images[0] ? (
                      <Image
                        src={l.product.images[0]}
                        alt={l.product.name[lang]}
                        width={160}
                        height={160}
                        sizes="56px"
                      />
                    ) : (
                      <PhotoBlank note={t.product.photoBlank} compact />
                    )}
                  </span>
                  <span className="flex items-start justify-between gap-3">
                    <span>
                      <span className="t-label block">{l.product.name[lang]}</span>
                      <span className="t-label t-muted block pt-1">
                        {l.info
                          ? `${formatLength(l.info.length, lang)} · ${l.info.curl}`
                          : l.variant}
                        {` · ${l.qty}`}
                      </span>
                    </span>
                  </span>
                </li>
              ))}
              {/* Подарок за промокод добавляет сервер — в корзине витрины его
                  нет, и без этой строки он молча исчез бы из состава заказа. */}
              {(quote?.lines ?? [])
                .filter((l) => l.isGift)
                .map((l) => (
                  <li
                    key={`gift-${l.sku}`}
                    className="flex items-center justify-between gap-3 border-b border-[var(--color-rule)] py-4"
                  >
                    <span className="t-label">{l.name}</span>
                    <span className="badge badge-sale">{c.gift}</span>
                  </li>
                ))}
            </ul>

            {/* Промокод: подтверждает его сервер, поэтому ответ приходит не
                мгновенно, а вместе с пересчётом корзины. */}
            <div className="mt-6">
              <label className="t-label t-muted" htmlFor="co-promo">
                {t.cart.promo}
              </label>
              <div className="mt-2 flex gap-px">
                <input
                  id="co-promo"
                  value={promoInput}
                  onChange={(e) => setPromoInput(e.target.value)}
                  className="t-nav min-w-0 flex-1 border border-[var(--color-rule)] bg-transparent px-3 py-3 uppercase"
                />
                <button
                  type="button"
                  className="btn px-5"
                  onClick={() => {
                    const code = promoInput.trim().toUpperCase()
                    // Решает всё равно сервер: он подтвердит код в расчёте.
                    setAppliedPromo(code)
                    // Корзина помнит промокод между страницами, но знает
                    // только свой демонстрационный список. Чужой код она не
                    // примет и промолчит — на оформление это не влияет, код
                    // уже ушёл в расчёт выше.
                    if (code) applyPromo(code)
                    else clearPromo()
                  }}
                >
                  {t.cart.promoApply}
                </button>
              </div>
              {quote && appliedPromo ? (
                <p className="t-label pt-2">
                  {quote.promo.applied ? (
                    <span className="flex items-center gap-2">
                      <span className="badge badge-sale">{quote.promo.code ?? appliedPromo}</span>
                      {t.cart.promoOk}
                    </span>
                  ) : (
                    <span style={{ color: 'var(--color-sale)' }}>{t.cart.promoBad}</span>
                  )}
                </p>
              ) : null}
            </div>

            <dl className="mt-8 flex flex-col gap-2" aria-busy={busy}>
              <Row label={t.cart.subtotal} value={quote ? money(quote.itemsTotal) : '—'} />
              {quote && quote.discountTotal > 0 ? (
                <Row label={t.cart.promo} value={`− ${money(quote.discountTotal)}`} accent />
              ) : null}
              <Row label={t.cart.shipping} value={deliveryText} />
            </dl>

            <hr className="hr my-5" />
            {/* Итог — только расчёт на текущий выбор: пока новый не пришёл,
                здесь «Считаем…», а не прежняя сумма. Не вошла доставка —
                так и подписано. */}
            <div className="flex items-baseline justify-between gap-4">
              <span className="t-h3">{totalHasDelivery(line) ? t.cart.total : t.cart.totalNoShipping}</span>
              <span className="t-h3" aria-live="polite">
                {fresh ? money(fresh.grandTotal) : quoteError ? '—' : c.recalc}
              </span>
            </div>
            {currency !== 'RUB' ? (
              <p className="t-label t-muted pt-2">{c.currencyNote.replace('{cur}', currency)}</p>
            ) : null}

            <button type="submit" className="btn mt-6 w-full" disabled={sending}>
              {sending ? c.sending : online ? c.submitPay : c.submit}
            </button>

            {/* Отказ сервера и его причина — словами и вслух: на монохромной
                витрине смена состояния иначе остаётся незамеченной. */}
            <p
              className="t-label pt-3"
              style={notice ? { color: 'var(--color-sale)' } : undefined}
              aria-live="polite"
            >
              {notice}
            </p>

            <p className="t-label t-muted pt-3">{c.agree}</p>
          </div>
        </aside>
      </form>
    </section>
  )
}

/* ─── Мелкие части ───────────────────────────────────────────────────────── */

/** Поле с подписью сверху и линией снизу — та же разметка, что в кабинете. */
function Field({
  id,
  label,
  hint,
  error,
  value,
  onChange,
  onBlur,
  type = 'text',
  autoComplete,
  placeholder,
  textarea = false,
}: {
  id: string
  label: string
  hint?: string
  error?: string
  value: string
  onChange: (v: string) => void
  onBlur?: () => void
  type?: string
  autoComplete?: string
  placeholder?: string
  textarea?: boolean
}) {
  const described = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ')
  const common = {
    id,
    value,
    onBlur,
    placeholder,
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

function Row({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="t-label t-muted">{label}</dt>
      <dd className="t-price text-end" style={accent ? { color: 'var(--color-sale)' } : undefined}>
        {value}
      </dd>
    </div>
  )
}
