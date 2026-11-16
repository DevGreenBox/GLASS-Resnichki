'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import { CONTENT, providerText, type ShopContacts } from '@/lib/content'
import {
  COUNTRIES,
  SHOP_CURRENCY,
  approxKey,
  chargeAmounts,
  rateKind,
  countryTo,
  formatAmount,
  formatLength,
  type Locale,
} from '@/lib/i18n'
import { variantLabel } from '@/lib/catalog'
import { useCatalog } from '@/components/CatalogProvider'
import { useStore } from '@/components/StoreProvider'
import { Choice } from '@/components/site/Choice'
import { ItemsText } from '@/components/site/ItemsText'
import { PaymentChoice } from '@/components/site/PaymentChoice'
import { PayOptionChoice, rateCaption } from '@/components/site/PayOptionChoice'
import { PhotoBlank } from '@/components/site/PhotoBlank'
import { PvzList } from '@/components/site/PvzList'
import { RecentOrders, useRecentOrders } from '@/components/site/RecentOrders'
import { Select } from '@/components/site/Select'
import { ManagerOrderForm } from '@/components/site/ManagerOrderForm'
import { SellerContacts } from '@/components/site/SellerContacts'
import { MANAGER_ORDER_UI } from '@/lib/manager-order'
import { saveOrder } from '@/lib/orders-store'
import { clearDraft, clearOrderKey, orderKeyBind, readDraft, readOrderKey, writeDraft, writeOrderKey } from '@/lib/checkout-draft'
import {
  NO_COUNTRY_OPTIONS,
  choiceShown,
  foreignShown,
  optionCharge,
  optionOff,
  optionsFor,
  pickOption,
  type CountryOptions,
} from '@/lib/pay-options'
import {
  NO_COUNTRY_PROVIDERS,
  NO_PROVIDERS,
  canChooseProvider,
  emailProblem,
  isApiError,
  validName,
  validPhone,
  type ApiErrorCode,
  type CdekCity,
  type CdekPvz,
  type CheckoutItem,
  type CountryProviders,
  type DeliveryChoice,
  type DeliveryType,
  type OrderCreated,
  type Quote,
} from '@/lib/checkout'
import {
  PROMO_MAX,
  attemptCounts,
  newIdempotencyKey,
  noticeHelp,
  orderFingerprint,
  paymentUrl,
  pickProvider,
  promoDelivery,
  promoInputCode,
  promoPending,
  promoSwap,
  promoView,
  providersFor,
  quoteBlock,
  quotePromo,
  rateWait,
  renewIdempotencyKey,
  repeatNote,
  samePromo,
  waitFor,
  type PromoReason,
  type PromoView,
} from '@/lib/checkout-pay'
import { usePageRestore } from '@/lib/page-restore'
import { cartGap } from '@/lib/catalog-snapshot'
import { UnreadLine } from '@/components/site/UnreadLine'
import { quoteIssues, stockLeft } from '@/lib/checkout-items'
import {
  CITY_MIN,
  chargeOnButton,
  cityExample,
  cityLabel,
  cityProblem,
  citySearch,
  cityState,
  deliveryChoice,
  deliveryLine,
  emptyPlace,
  foldTwins,
  pickCity,
  placeIn,
  pvzState,
  quoteBody,
  quoteForm,
  servedOnline,
  totalHasDelivery,
  totalNote,
  typeCity,
  type CityHints,
  type DeliveryForm,
  type Place,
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
 * чего не хватает. Пока считается расчёт, она так и подписана — «Считаем…».
 *
 * Страна, куда заказ на сайте пока не оформляется (`servedOnline`), получает
 * вместо формы адреса, доставки и оплаты заявку менеджеру (ManagerOrderForm):
 * корзина, страна и контакт уходят в админку (`POST /leads`, `manager_order`),
 * менеджер свяжется и предложит способ оплаты и доставки; рядом — контакты
 * продавца из админки (WhatsApp, Instagram), а письмо с корзиной — запасной
 * путь, если заявка не ушла. Та же заявка — по явному выбору в России и ЕАЭС
 * («Нет карты российского банка?» под оплатой, Т2).
 *
 * Суммы — в валюте расчёта (рубли), без пересчёта: их и спишет банк. Цены на
 * витрине в другой валюте — тогда итог подписан «К оплате», под ним та же
 * сумма справочно («≈ … по курсу магазина») и что рубли пересчитает банк
 * покупателя, а кнопка называет сумму списания (аудит A-16, B-03).
 */

type Delivery = DeliveryType

/** Хранилище вкладки. В браузере с запретом бросает уже само обращение к нему. */
function tabStore(): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

/**
 * Расчёт вместе с телом запроса, на который он ответ, и промокодом из него:
 * что сказать о коде, видно и по прежнему расчёту на тот же код.
 */
type QuoteState = { key: string; promo: string; data: Quote } | null

/**
 * Прежний расчёт без права быть свежим: ключ пуст и ни с одним запросом не
 * совпадёт. По нему видны «Товары», но не доставка и не «Итого».
 */
function staleQuote(prev: QuoteState): QuoteState {
  return prev ? { ...prev, key: '' } : null
}

export function CheckoutView({
  lang,
  online = false,
  providers = NO_COUNTRY_PROVIDERS,
  options = NO_COUNTRY_OPTIONS,
  contacts = { phone: null, email: null },
}: {
  lang: Locale
  online?: boolean
  /** Способы онлайн-оплаты из админки по странам; читаются, только когда `online`. */
  providers?: CountryProviders
  /** Варианты оплаты (в рублях, в долларах, в евро) по странам — пачка 11; только когда `online`. */
  options?: CountryOptions
  /**
   * Контакты продавца из админки — телефон, почта, WhatsApp и Instagram — для
   * заказа через менеджера.
   */
  contacts?: ShopContacts
}) {
  const t = CONTENT[lang]
  const c = t.checkout
  const router = useRouter()
  const { cart, promo, applyPromo, clearPromo, currency, country, setCountry, ready, clear, remove, rates } = useStore()
  // Каталог — языка этой страницы, из провайдера. Раньше оформление читало
  // общий для всего сервера массив, который каждая отрисовка перезаписывала
  // каталогом своего языка: при одновременных /ru/checkout и /en/… названия
  // приходили на чужом языке, и HTML расходился с браузером (аудит E-16).
  // `complete` — каталог прочитан целиком: иначе строке корзины, которой в нём
  // нет, просто нечего показать, и это не «корзина пуста» (A-19, E-05).
  const { products, ok, complete } = useCatalog()

  /* ─── Что заказываем ──────────────────────────────────────────────────── */

  // Позиции считаются от `cart` (состояния хранилища), а не от производного
  // списка: иначе ссылка на массив менялась бы каждую перерисовку и пересчёт
  // корзины на сервере уходил бы в бесконечный круг.
  const items = useMemo<CheckoutItem[]>(
    () =>
      cart
        .map((l) => {
          const product = products.find((p) => p.id === l.id)
          return product ? { slug: product.slug, sku: l.variant, qty: l.qty } : null
        })
        .filter((i): i is CheckoutItem => i !== null),
    [cart, products],
  )

  const rows = cart
    .map((l) => {
      const product = products.find((p) => p.id === l.id)
      if (!product) return null
      const info = product.variants.find((v) => v.sku === l.variant)
      return { ...l, product, info }
    })
    .filter((l): l is NonNullable<typeof l> => l !== null)
  /*
    Строки, чьих карточек нет в каталоге: не загрузились (E-05). Они видны в
    составе заказа заглушкой — «не загрузилось — в заказ не войдёт» и «Убрать»
    (пачка 9а++), — и в заказ не уходят: позиции и расчёт — только по
    прочитанным (`items`), «Итого» — без них, и это сказано под суммой.
    Отправить заказ без них можно, но только явно — «Оформить без них»;
    после заказа они остаются в корзине (`clear` уносит только отправленное).
    Раньше оформление ждало, «пока загрузятся все», и одна стабильно
    сломанная карточка запирала его навсегда.

    «Обновить страницу» — `router.refresh()`: неполный каталог сюда доезжает
    и при мягком переходе (макет со снимком не перерисовывается), а страница
    оформления динамическая, и обновление перерисует макет со свежим каталогом.
  */
  const gap = cartGap(cart.length, rows.length, complete)
  const unreadLines = cart.filter((l) => !products.some((p) => p.id === l.id))
  const reload = () => router.refresh()
  // Согласие «оформить без них» — на этот набор строк: сменился (одна
  // загрузилась, другая отвалилась) — спрашиваем снова.
  const unreadKey = unreadLines.map((l) => `${l.id}|${l.variant}`).join(',')
  const [withoutUnread, setWithoutUnread] = useState<string | null>(null)
  const unreadPending = unreadLines.length > 0 && withoutUnread !== unreadKey

  /* ─── Поля ────────────────────────────────────────────────────────────── */

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')
  const [comment, setComment] = useState('')
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const [submitted, setSubmitted] = useState(false)
  // Поля, которые после неудачной отправки покупатель ещё не видел: адрес,
  // открытый «Доставить курьером», город после повтора подсказок. Красным они
  // становятся, как и до отправки, — после ухода из поля или новой отправки.
  // Иначе пустое поле горело ошибкой раньше, чем в него успевали что-то ввести.
  const [quiet, setQuiet] = useState<Record<string, boolean>>({})

  // Оформляется ли заказ в страну покупателя на сайте. Нет — вместо формы
  // блок «через менеджера»; правило и список стран — в lib/checkout-delivery.
  const served = servedOnline(country)
  // Заказ через менеджера по явному выбору (Т2, Т8): в стране, где заказ на
  // сайте есть, покупательнице так удобнее — нет карты российского банка.
  // Тогда, как и в стране без онлайн-оплаты, вместо адреса, доставки и
  // оплаты — заявка с корзиной (ManagerOrderForm). «Вернуться» снимает выбор.
  const [viaManager, setViaManager] = useState(false)
  const manager = !served || viaManager
  const here = COUNTRIES.find((x) => x.code === country)
  const [method, setMethod] = useState<Delivery>('courier')
  const delivery: Delivery = method
  // Смена способа открывает поле, которого покупатель ещё не видел: адрес или
  // список пунктов. Ошибку «не заполнено» ему показываем не сразу (`quiet`).
  const switchMethod = (next: Delivery) => {
    setMethod(next)
    setQuiet((prev) => ({ ...prev, [next === 'courier' ? 'address' : 'pvz']: true }))
  }

  /*
    Город, текст поля и пункт выдачи действительны только в стране, где
    выбраны (`Place`). Страну меняют в подвале, в корзине или здесь же, и выбор
    сбрасывается в той же отрисовке — так React советует подстраивать
    состояние под сменившееся значение, без эффекта и без кадра с Москвой
    «из Испании». Расчёт сбрасывается вместе с ним: его ключ — тело запроса,
    а в нём теперь нет доставки.

    Город и пункт после сброса — новые, пустые поля: «выберите город из
    списка» под ними — как под любым незаполненным полем, после ухода из
    него или отправки. Раньше поле, тронутое ещё в прежней стране, краснело
    сразу после смены страны, до всяких действий покупателя (живая проверка
    04.11.2026).
  */
  const [placeState, setPlace] = useState<Place>(() => emptyPlace(country))
  if (placeState.country !== country) {
    setPlace(emptyPlace(country))
    setTouched((prev) => ({ ...prev, city: false, pvz: false }))
    setQuiet((prev) => ({ ...prev, city: true, pvz: true }))
  }
  const place = placeIn(placeState, country)
  const { city, input: cityInput, pvzCode } = place

  /*
    Черновик формы (lib/checkout-draft, ревью, мелочь 5): «Вернуться в корзину»
    из отказа не стирает набранное. Читаем один раз и в отрисовке, как подстройку
    места выше: до `ready` форма не рисуется, поэтому сервер и первая отрисовка в
    браузере видят одно и то же, а страна покупательницы уже известна (место другой
    страны не подходит).
  */
  const [draftRead, setDraftRead] = useState(false)
  if (ready && !draftRead) {
    setDraftRead(true)
    const draft = readDraft(tabStore())
    if (draft) {
      setName(draft.name)
      setEmail(draft.email)
      setPhone(draft.phone)
      setAddress(draft.address)
      setComment(draft.comment)
      setMethod(draft.method)
      if (draft.place?.country === country) setPlace(draft.place)
    }
  }
  useEffect(() => {
    if (draftRead) writeDraft(tabStore(), { name, email, phone, address, comment, method, place })
  }, [draftRead, name, email, phone, address, comment, method, place])
  /*
    Заявка менеджеру принята: её контакты больше негде и незачем хранить, а за этим
    компьютером следующей может сесть другая (ревью, С-1). Стираем и черновик, и
    поля в памяти: иначе запись выше вернула бы черновик от любой перемены, хотя бы
    от смены страны. «Вернуться к оформлению» после этого ведёт к чистой форме, без
    красных подсказок к полям, которых покупательница ещё не видела.
    «Не знаем, дошла ли» сюда не попадает: там набранное ещё нужно.
  */
  const forgetBuyer = () => {
    clearDraft(tabStore())
    clearOrderKey(tabStore())
    setName('')
    setEmail('')
    setPhone('')
    setAddress('')
    setComment('')
    setPlace(emptyPlace(country))
    setTouched({})
    setSubmitted(false)
    setQuiet({})
  }

  // Список подсказок: открывает его набор текста или нажатие на поле;
  // закрывают Escape, уход фокуса из поля и списка, выбор и отправка формы.
  // Раньше он висел, пока город не выбран, поверх подписи, ошибки «выберите
  // город из списка» и следующего поля.
  const [listOpen, setListOpen] = useState(false)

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
  // `wait` — пункты не пришли из-за «слишком много запросов» (429): через сколько секунд повторить.
  const [pvzData, setPvzData] = useState<{
    city: number
    points: CdekPvz[]
    failed: boolean
    wait?: number
  } | null>(null)
  // Повтор пунктов выдачи, как и подсказок, — сменой числа.
  const [pvzTry, setPvzTry] = useState(0)

  // Ищем по названию: регион, который встал в поле с выбранной подсказкой,
  // поиску не нужен (`citySearch`).
  const cityQuery = citySearch(cityInput)
  // Подсказки ищутся в стране покупателя: «Минск» у белоруса — столица, а не
  // посёлок под Красноярском. Поле есть только в странах, где заказ
  // оформляется на сайте, а это все — зона СДЭК.
  const hintCountry = country
  const cityNow = cityState({ query: cityQuery, country: hintCountry, cityCode: city.code, hints: cityHints })
  // Полные двойники (название, регион и район) — одной строкой (`foldTwins`).
  const suggestions = listOpen && cityNow === 'pick' ? foldTwins(cityHints.items) : []
  // Пример города для подсказки и пустого поля — из страны покупателя.
  const example = cityExample(country)
  const pvzNow = pvzState({ cityCode: city.code, pvzCode, loaded: pvzData })
  const points = delivery === 'pvz' && (pvzNow === 'pick' || pvzNow === 'chosen') ? (pvzData?.points ?? []) : []

  // Способ онлайн-оплаты. Список — страны покупателя (у России свой, у
  // остальных свой), и смена страны здесь же меняет его в той же отрисовке:
  // списки всех стран оформления пришли со страницей. Выбор показывается,
  // когда страна предлагает два способа и больше; отмечен выбранный
  // покупателем, если страна его предлагает, иначе её способ по умолчанию
  // (`pickProvider`). Без выбора способ в заказ не уходит — его решает админка.
  // Пустой список (`none`) — онлайн-оплаты у страны нет: заказ оформляется,
  // и магазин свяжется с покупателем сам.
  const payList = online ? providersFor(providers, country).providers : NO_PROVIDERS
  const noOnline = online && payList.none === true
  const choosePay = online && canChooseProvider(payList)
  const [picked, setProvider] = useState('')
  const provider = pickProvider(payList, picked)
  const onlyPay =
    online && payList.providers.length === 1 ? providerText(lang, payList.providers[0]) : null

  // Вариант оплаты — в рублях картой российского банка или СБП, в долларах
  // или евро иностранной картой (пачка 11): чем платить, решает покупательница,
  // а не страна доставки. Блок «Как будете платить» заменяет выбор способа,
  // только когда админка прислала иностранный вариант (`choiceShown`); иначе
  // витрина выглядит, как раньше. Онлайн-оплаты у страны нет — не показывается.
  const optList = online ? optionsFor(options, country) : []
  // Заказ через менеджера — оплаты на сайте нет, и суммы в валюте в итогах тоже.
  const chooseOption = online && !noOnline && !manager && choiceShown(optList)
  const [pickedOption, setOption] = useState('')

  /* ─── Серверный расчёт ────────────────────────────────────────────────── */

  // Расчёт хранится с телом запроса, на который он ответ (`key`): см. `fresh`.
  const [quoteState, setQuoteState] = useState<QuoteState>(null)
  const [quoteError, setQuoteError] = useState<ApiErrorCode | null>(null)
  /** Для `rate` (429): через сколько секунд повторить расчёт и отправку заказа. */
  const [quoteWait, setQuoteWait] = useState(0)
  const [sendWait, setSendWait] = useState(0)
  const [badSlugs, setBadSlugs] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [sending, setSending] = useState(false)
  /** Номер созданного заказа: страница уходит на «заказ принят» или в банк. */
  const [placed, setPlaced] = useState<string | null>(null)
  const [sendError, setSendError] = useState<ApiErrorCode | null>(null)
  /** Почему админка не приняла промокод при отправке — если назвала причину. */
  const [sendPromo, setSendPromo] = useState<PromoReason | null>(null)
  /** Какое поле не приняла админка при отправке (`field`, аудит A-20). */
  const [sendField, setSendField] = useState<'email' | null>(null)

  /*
    Промокод применяется кнопкой, а не по каждой букве: иначе сервер считал бы
    корзину на каждый введённый символ и отвечал «такого кода нет» на половине.

    Применённый код — из хранилища корзины, а не своё состояние: он один в
    корзине и здесь и приходит в расчёт сразу, как хранилище прочитано
    (аудит A-09). Раньше он брался при первой отрисовке, когда хранилище ещё
    не прочитано, и после перезагрузки оформления в расчёт не попадал.

    Поле — своё: в нём набирают следующий код. Сменился применённый
    (прочитано хранилище, «Применить», «Убрать», другая вкладка) — поле
    показывает его, а отказ заказа по прежнему коду снимается: он был не про
    этот. Подстройка в отрисовке, как у страны выше.
  */
  const appliedPromo = promo ?? ''
  const [promoInput, setPromoInput] = useState(appliedPromo)
  const [promoShown, setPromoShown] = useState(appliedPromo)
  // «Оформить» нажато, а в поле не тот код, что применён (A-07): просим «Применить».
  const [promoNudge, setPromoNudge] = useState(false)
  /**
   * «Применить» с другим кодом поверх действующего (пачка 16): код из поля и
   * код, который действует сейчас. Коды не складываются — спрашиваем, заменить
   * ли, а не вытесняем молча (`promoSwap`).
   */
  const [swapAsk, setSwapAsk] = useState<{ next: string; current: string } | null>(null)
  if (promoShown !== appliedPromo) {
    setPromoShown(appliedPromo)
    setPromoInput(appliedPromo)
    setPromoNudge(false)
    if (sendError === 'promo') {
      setSendError(null)
      setSendPromo(null)
    }
  }
  // Свежие заказы этого браузера — для пустой корзины (см. ниже).
  const recent = useRecentOrders()
  // Повтор расчёта: смена числа заново отправляет тот же запрос. Раньше
  // «Магазин не ответил. Попробуйте ещё раз» повторить было нечем (аудит A-12).
  const [quoteTry, setQuoteTry] = useState(0)

  // Доставку отправляем в расчёт только когда она определена: город выбран из
  // подсказки (есть код СДЭК), а для пункта выдачи выбран и пункт. Буквы в
  // поле городом не считаются — правило и причины в lib/checkout-delivery.
  // Через менеджера доставку не считаем — её назовёт он (`quoteForm`).
  const form: DeliveryForm = quoteForm({ type: delivery, cityCode: city.code, pvzCode }, manager)
  const choice: DeliveryChoice | null = deliveryChoice(form, city.name)
  // Строка, а не объект: эффект расчёта ниже зависит от её значения, и пока
  // покупатель печатает город, она не меняется — запрос не уходит. Код,
  // который заказ отверг, в расчёт не идёт (`quotePromo`): иначе рядом с
  // «вы уже воспользовались этим промокодом» стояли бы скидка и итог с ней.
  const quoteRequest = quoteBody({
    lang,
    items,
    promoCode: quotePromo(appliedPromo, sendError === 'promo' ? sendPromo : undefined),
    form,
    cityName: city.name,
  })

  /*
    Отпечаток заказа, который ушёл бы сейчас: позиции, контакты, доставка с
    адресом, промокод, комментарий, страна (lib/checkout-pay, `orderFingerprint`).

    Отказ отправки — про тот заказ, что ушёл. Покупатель поправил расчёт или
    контакты — отказ снимается сразу, а не при следующем нажатии (аудит A-08 Г):
    раньше «нет в наличии» или «магазин не ответил» висели над уже
    исправленным заказом. Отказ по промокоду — своё правило: он держится, пока
    код тот же (см. выше), — тот же код админка отвергнет снова. Подстройка в
    отрисовке, как у страны и промокода.
  */
  const orderDelivery = choice ? { ...choice, address: delivery === 'courier' ? address.trim() : undefined } : null
  const orderPrint = orderFingerprint({
    items,
    customer: { name, email, phone },
    delivery: orderDelivery,
    promoCode: appliedPromo,
    comment,
    country,
  })
  /** Отпечаток заказа, отправка которого не удалась; `null` — снимать нечего. */
  const [failedPrint, setFailedPrint] = useState<string | null>(null)
  if (failedPrint !== null && failedPrint !== orderPrint) {
    setFailedPrint(null)
    if (sendError !== 'promo') {
      setSendError(null)
      setSendPromo(null)
      setSendField(null)
      setBadSlugs([])
    }
  }

  /**
   * Ключ идемпотентности живёт, пока заказ не создан или не отклонён.
   *
   * Он нужен ровно для того, чтобы второе нажатие (двойной клик, повтор после
   * обрыва связи, таймаута, 5xx) не создало второй заказ: по тому же ключу
   * админка вернёт тот же заказ, а не оформит новый. Поэтому после сбоя ключ
   * прежний. Новый — только после окончательного отказа с причиной (400, 409,
   * 422; lib/checkout-pay, `renewIdempotencyKey`): заказа нет, покупатель
   * исправит форму, и исправленная должна уйти новым заказом, а не повтором.
   *
   * Значение считается один раз, при первой отрисовке. В разметку оно не
   * попадает, поэтому серверная и браузерная отрисовки могут считать его
   * каждая своё — расхождения в разметке это не создаёт. `randomUUID` есть не
   * во всех браузерах, и без проверки оформление падало целиком (аудит B-15):
   * запасной путь — в `newIdempotencyKey`. Перезагрузку посреди отправки ключ
   * переживает: при нажатии берётся сохранённый для этого состава корзины
   * (lib/checkout-draft, `readOrderKey`).
   */
  const [idempotencyKey, setIdempotencyKey] = useState(() => newIdempotencyKey())
  /**
   * Отпечатки заказа всех попыток под этим ключом (аудит A-21 Б, пачка 9а+).
   * Ключ после сбоя связи прежний — иначе при потерянном ответе вышел бы
   * второй заказ. Но если покупатель тем временем поправил заказ, а ручка
   * ответила повтором (200), — админка вернула заказ одной из прежних попыток,
   * и сказать это надо словами (`repeatNote`). Новый ключ — и отпечатки — заново.
   */
  const [keyPrints, setKeyPrints] = useState<string[]>([])

  // «Назад» из банка: страница разморожена на «Отправляем…», а корзина уже
  // пуста — заказ создан. Ведём на его страницу: там «Оплатить» тем же
  // способом и статус, который перечитывается сам.
  //
  // Переход жёсткий, `location.replace`, а не `router.replace`: Next 16 сам
  // слушает `pageshow` с `persisted` и следом за нашим слушателем
  // восстанавливает роутер на текущий адрес (`ACTION_RESTORE`) — мягкий
  // переход им перебивался, и экран навсегда оставался «Отправляем…»
  // (живая проверка 04.11: Chromium через прокси, снимающий `no-store`; Safari
  // кладёт страницу в bfcache и с ним). `replace`, а не
  // `assign`: запись оформления в истории заменяется страницей заказа, и
  // «Назад» с неё ведёт в корзину, а не снова сюда — круга нет.
  usePageRestore(() => {
    if (placed) window.location.replace(`/${lang}/orders/${encodeURIComponent(placed)}`)
  })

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
            const asked = (JSON.parse(quoteRequest) as { promoCode?: string }).promoCode ?? ''
            setQuoteState({ key: quoteRequest, promo: asked, data })
            setQuoteError(null)
            setBadSlugs([])
          } else {
            const code = isApiError(payload) ? payload.error : 'upstream'
            // Магазин не ответил или просит подождать (`rate`) — состав корзины
            // от этого не изменился, и «Товары» прежнего расчёта остаются на
            // экране (см. `staleQuote`). Отказ по существу (позиция снята,
            // оформление не подключено) прежние суммы обнуляет: они больше не
            // про этот заказ.
            setQuoteState(code === 'upstream' || code === 'rate' ? staleQuote : null)
            if (code === 'rate') setQuoteWait(rateWait(payload))
            setQuoteError(code)
            setBadSlugs(isApiError(payload) ? (payload.slugs ?? []) : [])
          }
        })
        .catch(() => {
          // Отмена предыдущего запроса — не ошибка: его результат уже не нужен.
          if (ctrl.signal.aborted) return
          setQuoteState(staleQuote)
          setQuoteError('upstream')
          // Сеть оборвалась — названий нет: прежние к этому сбою не относятся.
          setBadSlugs([])
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setBusy(false)
        })
    }, 350)
    return () => {
      clearTimeout(id)
      ctrl.abort()
    }
  }, [items.length, quoteRequest, quoteTry])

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
          const payload: unknown = await res.json().catch(() => null)
          // Не-200 — это «не загрузилось», а не «города нет»: без подсказки
          // заказ не оформить, и врать покупателю, что города нет, нельзя.
          const list = res.ok ? ((payload as { data?: CdekCity[] } | null)?.data ?? null) : null
          // Ответ на прежний текст новый не перетирает: тот уже отменён.
          if (ctrl.signal.aborted) return
          // 429 — не «не загрузился», а «повторите через N с» (аудит D-02).
          const wait = isApiError(payload) && payload.error === 'rate' ? rateWait(payload) : undefined
          setCityHints({ q: cityQuery, country: hintCountry, items: list ?? [], failed: list === null, wait })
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
        const payload: unknown = await res.json().catch(() => null)
        if (ctrl.signal.aborted) return
        const list = res.ok ? (payload as { data?: CdekPvz[] } | null)?.data : undefined
        // 429 — не «не загрузились», а «повторите через N с» (аудит D-02).
        const wait = isApiError(payload) && payload.error === 'rate' ? rateWait(payload) : undefined
        setPvzData({ city: code, points: list ?? [], failed: !list, wait })
      })
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        // Пустой список и несработавший запрос — разные вещи: в первом случае
        // пунктов нет, во втором мы просто не знаем.
        setPvzData({ city: code, points: [], failed: true })
      })
    return () => ctrl.abort()
  }, [delivery, city.code, pvzTry])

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
  // Заказ ниже минимума варианта (промокод, доставка, количество): вариант виден с причиной, но не
  // отмечен, — покупательница видит это до нажатия (`optionMoved` — под блоком).
  const optionId = chooseOption
    ? pickOption(optList, pickedOption, (o) => (fresh ? optionOff(o, fresh.grandTotal, fresh.foreign) : false))
    : ''
  const option = chooseOption ? (optList.find((o) => o.id === optionId) ?? null) : null
  const optionMoved = chooseOption && pickedOption !== '' && pickedOption !== optionId && optList.some((o) => o.id === pickedOption)
  const line = deliveryLine(form, fresh)

  /**
   * Суммы приходят в валюте магазина (рубль) и показываются в ней, без
   * пересчёта: в рублях их и спишет банк. Раньше они пересчитывались в валюту
   * витрины по курсу витрины, и покупатель подтверждал «120 AED», не видя,
   * сколько рублей спишут (аудит A-16, B-03). Справочная сумма в валюте
   * витрины — одна, под итогом (`chargeAmounts`).
   */
  const money = (value: number) => formatAmount(value, quote?.currency ?? SHOP_CURRENCY, lang)
  // Итог на текущий выбор — сумма списания и справочная в валюте витрины.
  const totalLine = fresh ? chargeAmounts(fresh.grandTotal, fresh.currency, currency, lang, rates) : null
  // Выбран вариант в валюте — банк спишет её, а не рубли: сумма из расчёта
  // (`totals.foreign`), её нет — по курсу варианта тем же правилом, что у
  // админки. Тогда «≈ в валюте витрины» и «банк спишет рубли» не к месту.
  const inCurrency =
    option && option.currency !== SHOP_CURRENCY && fresh ? optionCharge(option, fresh.grandTotal, fresh.foreign) : null
  const inCurrencyText = inCurrency ? formatAmount(inCurrency.amount, inCurrency.currency, lang) : null
  // Заказ отверг код — скидку прежнего расчёта (с кодом) не показываем, пока
  // не пришёл расчёт без него (`quotePromo`).
  const discountQuote = sendError === 'promo' ? fresh : quote

  /*
    «Доставку рассчитать не удалось» — только когда её и просили рассчитать.
    Пока город не выбран из списка, доставка в расчёт не уходит вовсе, и
    неудачей это называть нельзя: в строке доставки стоит «рассчитаем после
    выбора города из списка».
  */
  const deliveryUnknown = line.kind === 'unknown'
  const blocked = fresh !== null && (!fresh.fulfillable || deliveryUnknown)
  // Что из этого сказать над кнопкой: позиции сверх остатка — раньше доставки,
  // посылка не по весу или размеру — своим текстом (пачка 16, `quoteBlock`).
  const block = quoteBlock(fresh, line)
  // Почему расчёт не даёт оформить — по позициям (`issues`, аудит A-11): нет
  // остатка или снято с продажи, с названиями. Раньше на любую причину —
  // «часть позиций разобрали, уменьшите количество».
  const issues = fresh && !fresh.fulfillable ? quoteIssues(fresh.issues, items) : null

  /*
    Промокод под полем — по расчёту на этот же код (свежему или прежнему,
    пока считается новый) или по отказу заказа, если админка не приняла заказ
    из-за кода: расчёт идёт без почты и код «один на покупателя» пропускает,
    а заказ — нет (lib/checkout-pay, `promoView`).

    Отвергнутый код заказ не пропускает: причина — под полем и у кнопки,
    рядом — «Убрать» (аудит A-08). Раньше на любой отказ писалось «Такого
    промокода нет», кнопка оставалась живой, и заказ падал общим «проверьте
    поля и промокод».
  */
  const promoQuote = quoteState && samePromo(quoteState.promo, appliedPromo) ? quoteState.data : null
  const promoNow = promoView({
    applied: appliedPromo,
    quote: promoQuote,
    failed: quoteError !== null,
    refusal: sendError === 'promo' ? sendPromo : undefined,
    // Доставка в расчёте на этот выбор — посчитана, выбрана, но не посчитана,
    // или не выбрана (`delivery.calculated`, A-08 Б, пачка 9а+).
    delivery: promoDelivery(fresh, choice !== null),
    manager,
  })
  const promoRefusedText =
    promoNow.kind === 'refused'
      ? promoNow.reason
        ? `${c.promoReasons[promoNow.reason]} ${c.promoDrop}`
        : c.errPromo
      : ''
  /*
    Строка под полем: применён; принят, но без эффекта — почему, по виду кода
    (A-08 Б: бесплатная доставка — «после выбора города» или «и так
    бесплатна», остальные — «к этим товарам не действует»); отказ — причина.
  */
  const promoNote = (view: PromoView): string => {
    switch (view.kind) {
      case 'applied':
        return t.cart.promoOk
      case 'freeLater':
        return t.cart.promoFreeLater
      case 'freePending':
        return t.cart.promoFreePending
      case 'freeAnyway':
        return t.cart.promoFreeAnyway
      case 'noEffect':
        return t.cart.promoNoEffect
      case 'later':
        return t.cart.promoLater
      case 'noGain':
        return c.promoNoGain
      case 'manager':
        return c.promoManager
      case 'refused':
        return view.reason ? c.promoReasons[view.reason] : c.errPromo
      default:
        return c.recalc
    }
  }
  // В поле не тот код, что применён, — заказ ждёт «Применить» (A-07).
  const promoWaiting = promoPending(promoInput, appliedPromo)
  // Вопрос «заменить ли код» — пока в поле тот же второй код (пачка 16).
  const swapShown = swapAsk !== null && samePromo(promoInput, swapAsk.next) && promoWaiting
  // Расчёт на текущий выбор в пути: ни суммы, ни отказа. Кнопка оформления в
  // это время так и подписана — раньше нажатие молча проглатывалось.
  const calculating = fresh === null && quoteError === null
  // Повторять имеет смысл сбой связи и неудавшийся расчёт доставки, а не отказ
  // по существу (нет остатка, позиция снята, оформление не подключено).
  const canRetry =
    !sendError &&
    // Повтор не поможет ни остатку, ни посылке тяжелее, чем берёт СДЭК (пачка 16).
    (quoteError === 'upstream' || quoteError === 'rate' || (quoteError === null && block === 'delivery'))
  const retryQuote = () => {
    // Прежний ответ перестаёт быть ответом на этот выбор: пока считаем
    // заново, в доставке и «Итого» — «Считаем…», а не та же ошибка. Но сам
    // расчёт не выбрасываем: «Товары» показывают сумму, а не «—».
    setQuoteState(staleQuote)
    setQuoteError(null)
    setQuoteTry((n) => n + 1)
  }

  /* ─── Проверка полей ─────────────────────────────────────────────────── */

  // Город — только из подсказки: вписанный руками СДЭК угадывает сам, и
  // одноимённых у него десятки. Почему именно не так — пишем под полем.
  const cityIssue = cityProblem(cityNow, cityQuery)
  /** «Слишком много запросов — повторите через N с» (429, аудит D-02). */
  const rateText = (sec: number) => c.errRate.replace('{wait}', waitFor(sec, c.wait))

  /* Шаблон с `{items}` → текст с названиями позиций в `<bdi>` (`ItemsText`,
     тот же — у проверки промокода в корзине). */
  const withItems = (
    template: string,
    slugs: readonly string[],
    left?: Readonly<Record<string, number>>,
  ): React.ReactNode => (
    <ItemsText
      template={template}
      slugs={slugs}
      products={products}
      lang={lang}
      left={left}
      leftNote={left ? c.stockLeft : undefined}
    />
  )

  // Почта — тем же правилом, что у админки; не латиницей — так и сказано (A-20).
  const emailIssue = emailProblem(email)
  const fieldErrors: Record<string, string> = {
    name: validName(name) ? '' : c.badName,
    email: emailIssue === 'latin' ? c.badEmailLatin : emailIssue ? c.badEmail : '',
    phone: validPhone(phone) ? '' : c.badPhone,
    city: cityIssue
      ? cityIssue.text === 'cityFailed' && cityHints.wait
        ? rateText(cityHints.wait)
        : c[cityIssue.text].replace('{city}', example)
      : '',
    address: delivery === 'courier' && !address.trim() ? c.badAddress : '',
    // Пока город не выбран, пунктов на экране нет, и просить пункт рано:
    // ошибку и фокус забирает поле «Город». Красная строка «выберите пункт» —
    // только когда есть из чего выбрать; в городе без пунктов, пока они
    // грузятся или не загрузились, заказ тоже не уходит, но причина уже
    // написана в блоке, и фокус уходит на кнопку рядом — курьер или повтор.
    pvz: delivery === 'pvz' && pvzNow !== 'city' && pvzNow !== 'chosen' ? c.badPvz : '',
  }
  const shows = (field: string) =>
    (submitted && !quiet[field]) || touched[field] ? fieldErrors[field] : ''
  const blur = (field: string) => () => setTouched((prev) => ({ ...prev, [field]: true }))

  const errorText = (code: ApiErrorCode | null, wait = 0): React.ReactNode => {
    switch (code) {
      case null:
        return ''
      case 'rate':
        return rateText(wait || rateWait(null))
      case 'no-stock':
        // Админка назвала позицию (`issues`, docs/21 §2) — называем и мы.
        return badSlugs.length ? withItems(c.errStockItems, badSlugs) : c.errStock
      case 'invalid':
        // Админка не приняла почту, которую пропустила наша проверка: отказ —
        // у поля почты, и здесь про неё же, а не «проверьте контакты» (A-20).
        return sendField === 'email' ? c.badEmail : c.errInvalid
      case 'bad-request':
        return c.errInvalid
      case 'unavailable':
        // Сняты с продажи: уменьшение не поможет — только убрать (A-11).
        return badSlugs.length ? withItems(c.errGoneItems, badSlugs) : c.errUnavailable
      case 'not-configured':
        return c.errOff
      // Отказы ручки заказа по доставке: форма их не пропускает, сюда они
      // доходят из старой вкладки или закэшированного скрипта.
      case 'no-city':
        return c.badCity
      case 'no-pvz':
        return c.badPvz
      case 'country':
        return c.errCountry
      // Отказы админки в заказе по существу (lib/checkout-pay, `orderRefusal`).
      case 'nothing-to-pay':
        return c.errNothingToPay
      case 'payments-off':
        return c.errPaymentsOff
      case 'promo':
        // Причина названа (`promoReason`) — она, и что делать: оформить без кода.
        return sendPromo ? `${c.promoReasons[sendPromo]} ${c.promoDrop}` : c.errPromo
      case 'no-delivery':
        return c.deliveryUnknown
      case 'upstream':
        // Магазин не подтвердил названные позиции (П-1 повторного ревью 9а8) — называем их.
        return badSlugs.length ? withItems(c.errRetryItems, badSlugs) : c.errNetwork
      default:
        return c.errNetwork
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    // Заказ в эту страну принимает менеджер (или покупательница выбрала его
    // сама) — кнопки заказа на экране нет, но неявную отправку гасим и здесь:
    // заявку отправляет её собственная кнопка (ManagerOrderForm).
    if (manager) return
    setSubmitted(true)
    setQuiet({})
    // Отказ по промокоду остаётся, пока код тот же: тот же код админка
    // отвергнет снова. Снимают его «Убрать» и «Применить» с другим кодом.
    if (sendError !== 'promo') {
      setSendError(null)
      setSendPromo(null)
    }
    setSendField(null)
    // Список подсказок закрывается: фокус уходит к первой ошибке, и висящий
    // список закрывал бы поля под «Городом».
    setListOpen(false)
    // В поле набран не тот код, что применён: «нажмите „Применить“» — вместе
    // с ошибками полей, чтобы второй отказ не ждал второго нажатия.
    setPromoNudge(promoWaiting)

    const bad = Object.entries(fieldErrors).find(([, message]) => message)
    if (bad) {
      document.getElementById(`co-${bad[0]}`)?.focus()
      return
    }
    // В заказ уходит только применённый код. Набранный, но не применённый
    // молча не отправляем ни с прежним кодом, ни без него (аудит A-07).
    if (promoWaiting) {
      // Висит вопрос «заменить ли код» — фокус на его кнопку, а не в поле.
      document.getElementById(swapShown ? 'co-promo-swap' : 'co-promo')?.focus()
      return
    }
    // Отвергнутый код заказ не пропустит: причина уже на экране, фокус — на «Убрать».
    if (promoNow.kind === 'refused') {
      document.getElementById('co-promo-drop')?.focus()
      return
    }
    // Часть корзины не загрузилась — без согласия заказ без неё не уходит
    // (пачка 9а++): у кнопки — почему, фокус — на «Оформить без них».
    if (unreadPending) {
      document.getElementById('co-without')?.focus()
      return
    }
    // Нечего отправлять, пока сервер не подтвердил состав и суммы — именно
    // этого выбора, а не прежнего: на экране в это время «Считаем…».
    if (!fresh || !choice || blocked) return

    setSending(true)
    // Прошлая попытка могла оборваться перезагрузкой и всё же создать заказ: тот же
    // состав корзины — её ключ и её отпечатки, а не новый заказ (финальный обход, С-1).
    const bind = orderKeyBind(items)
    const kept = readOrderKey(tabStore(), bind)
    const orderKey = kept?.key ?? idempotencyKey
    // С чем уходили прежние попытки под этим ключом — сверяется с повтором.
    const earlierPrints = kept && kept.key !== idempotencyKey ? kept.prints : keyPrints
    setIdempotencyKey(orderKey)
    setKeyPrints([...earlierPrints, orderPrint])
    writeOrderKey(tabStore(), { key: orderKey, bind, prints: [...earlierPrints, orderPrint] })
    try {
      const res = await fetch('/api/checkout/order', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(orderKey ? { 'Idempotency-Key': orderKey } : {}),
        },
        body: JSON.stringify({
          items,
          customer: { name, email, phone },
          // То же, что в отпечатке (`orderDelivery`): что ушло, то и сверяется.
          delivery: orderDelivery,
          ...(appliedPromo ? { promoCode: appliedPromo } : {}),
          ...(comment.trim() ? { comment: comment.trim() } : {}),
          // Вариант оплаты (пачка 11) — вместо способа: провайдера решает админка.
          ...(chooseOption && optionId
            ? { paymentOption: optionId }
            : choosePay && provider
              ? { paymentProvider: provider }
              : {}),
          lang,
          country,
        }),
      })
      const payload: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        // Окончательный отказ — следующая отправка уйдёт новым заказом; сбой
        // и 5xx — тем же ключом, чтобы повтор не создал второй заказ.
        if (renewIdempotencyKey(res.status, payload)) {
          setIdempotencyKey(newIdempotencyKey())
          setKeyPrints([])
          clearOrderKey(tabStore())
        } else if (!attemptCounts(res.status)) {
          // Отказ лимитом заказа не создавал — в попытки под ключом не идёт (М-7).
          setKeyPrints(earlierPrints)
        }
        setSendError(isApiError(payload) ? payload.error : 'upstream')
        if (isApiError(payload) && payload.error === 'rate') setSendWait(rateWait(payload))
        setBadSlugs(isApiError(payload) ? (payload.slugs ?? []) : [])
        setSendPromo(isApiError(payload) ? (payload.promoReason ?? null) : null)
        const field = isApiError(payload) ? (payload.field ?? null) : null
        setSendField(field)
        // Правка заказа снимет этот отказ (A-08 Г).
        setFailedPrint(orderPrint)
        setSending(false)
        if (field) document.getElementById(`co-${field}`)?.focus()
        return
      }

      const order = (payload as { data: OrderCreated }).data
      // Токен — единственный ключ к статусу заказа, и выдаётся он один раз.
      // Страна — рядом: «Оплатить» на странице заказа возьмёт способы той же
      // страны, что предлагались здесь. Язык — тоже: по ссылке из письма
      // страница заказа откроется на нём, а не на языке браузера.
      // Вариант оплаты — тоже: «Оплатить заново» начнёт с него, если ссылку не выдали.
      saveOrder(order.number, order.accessToken, country, lang, chooseOption ? optionId : undefined)
      clearDraft(tabStore())
      clearOrderKey(tabStore())
      setPlaced(order.number)
      // Из корзины уходит то, что ушло в заказ (пачка 9а+): строка, которой
      // в заказе не было, осталась бы потерянной вместе с ним.
      clear(rows.map((l) => ({ id: l.id, variant: l.variant })))
      // Повтор по прежнему ключу, а заказ с тех пор поправлен: админка вернула
      // заказ одной из прежних попыток (A-21 Б). Не в банк и не на «заказ
      // принят» — на страницу заказа: там видно, что именно заказано, сказано,
      // что изменения не учтены (или «проверьте состав и адрес», если заказ мог
      // создать и последний вариант), и есть «Оплатить», если платить онлайн.
      const repeat = repeatNote(res.status, earlierPrints, orderPrint)
      if (repeat) {
        router.push(`/${lang}/orders/${encodeURIComponent(order.number)}?repeat=${repeat}`)
        return
      }
      // Только https (lib/checkout-pay, `paymentUrl`); иная ссылка — как не выданная.
      const url = order.paymentUrl ? paymentUrl(order.paymentUrl) : null
      if (url) {
        // Онлайн-оплата: заказ создан, дальше покупателя ведёт эквайринг.
        // `assign`, а не присваивание `href`: то же самое для браузера, но
        // React Compiler считает запись в `window` из компонента ошибкой.
        window.location.assign(url)
        return
      }
      // Заказ создан, а ссылку на оплату админка не выдала (или выдала не
      // https): «заказ принят» сразу скажет «не удалось открыть оплату» и даст
      // повторить, а не будет ждать подтверждения банка, в котором покупатель
      // не был (аудит B-04).
      const done = new URLSearchParams({ number: order.number })
      if (order.paymentError || order.paymentUrl) done.set('payment', 'error')
      router.push(`/${lang}/checkout/done?${done}`)
    } catch {
      setSendError('upstream')
      // Сеть оборвалась — названий позиций нет: прежние (из расчёта) к этому отказу не относятся.
      setBadSlugs([])
      setFailedPrint(orderPrint)
      setSending(false)
    }
  }

  /* ─── Отрисовка ──────────────────────────────────────────────────────── */

  // До чтения localStorage не показываем ни форму, ни пустую корзину: иначе у
  // того, у кого корзина полная, мигнёт «корзина пуста».
  if (!ready) return <div className="wrap sec" style={{ minHeight: '50vh' }} />

  // Отправленный заказ уводит на страницу «заказ принят», и корзина к этому
  // моменту уже очищена: показывать её пустоту вместо перехода нельзя.
  if (placed) {
    return (
      <section className="wrap sec-tall">
        <p className="t-lead" aria-live="polite">
          {c.sending}
        </p>
      </section>
    )
  }

  // Корзина пуста, а в браузере свежий заказ — чаще всего это «Назад» из
  // банка без bfcache (аудит B-07): заказ создан, корзина отдана ему. Путь к
  // заказу — главная кнопка, каталог — вторая.
  //
  // Строки в корзине есть, а каталога нет (админка не ответила) или он
  // неполный и ни одной из них в нём нет — это не «Корзина пуста»: строки
  // целы и покажутся, когда каталог прочитается. Слова — те же, что в корзине
  // (аудит A-19).
  // Ни одна строка не загрузилась — оформлять нечего, но строки видны
  // заглушками с «Убрать», рядом — «Обновить страницу» (пачка 9а++).
  if (!rows.length) {
    const lost = gap === 'lost' || unreadLines.length > 0
    // Каталог работает, не загрузились только эти карточки — не «каталог
    // недоступен» (М-3, пачка 9а+++).
    const partOnly = lost && ok
    // Свежий заказ — главная кнопка и тогда, когда в корзине остались одни
    // незагрузившиеся строки: так бывает сразу после «Оформить без них» и
    // «Назад» без bfcache (Н2, пачка 9а+++).
    const hasOrder = recent.length > 0
    return (
      <section className="wrap sec-tall">
        <h1 className="t-h2">{c.title}</h1>
        {hasOrder ? <RecentOrders lang={lang} orders={recent} /> : null}
        <p className={`t-lead t-muted ${hasOrder ? 'mt-10' : 'mt-6'}`}>{lost ? (partOnly ? t.cart.unreadOnly : t.catalog.offline) : t.cart.empty}</p>
        {lost && !partOnly ? <p className="t-label t-muted mt-3 max-w-sm">{t.catalog.offlineHint}</p> : null}
        {unreadLines.length ? (
          <>
            <ul className="mt-8 flex max-w-xl flex-col">
              {unreadLines.map((l) => (
                <UnreadLine
                  key={`${l.id}-${l.variant}`}
                  compact
                  line={l}
                  note={t.cart.unread}
                  removeLabel={t.cart.remove}
                  onRemove={() => remove(l.id, l.variant)}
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

  // Строка «Доставка»: без города из списка — ни цены, ни ошибки, а просьба
  // его выбрать (правило — в lib/checkout-delivery). В страну, куда заказ
  // принимает менеджер, — так и сказано.
  const deliveryText = ((): string => {
    if (manager) return t.cart.shippingManual
    switch (line.kind) {
      case 'city':
        return c.deliveryWait
      case 'pvz':
        // Пунктов в городе нет или список не загрузился — выбирать не из
        // чего, почему — сказано в блоке пунктов слева.
        return pvzNow === 'empty' || pvzNow === 'failed' ? '—' : c.pvzChoose
      case 'pending':
        return quoteError ? '—' : c.recalc
      case 'unknown':
        // Почему — сказано один раз, под кнопкой, рядом с «Попробовать ещё раз».
        return '—'
      case 'free':
        return t.cart.shippingFree
      case 'cost':
        return money(line.amount)
    }
  })()

  // Цены на витрине не в рублях — кнопка называет сумму списания: на ней
  // покупатель и соглашается платить (аудит B-03). Только с посчитанной
  // доставкой: до выбора города итог без неё — не та сумма (`chargeOnButton`).
  // Вариант в валюте — сумма в ней: её и спишет банк (пачка 11).
  const withCharge = (text: string) =>
    !chargeOnButton(line)
      ? text
      : inCurrencyText
        ? `${text} · ${inCurrencyText}`
        : totalLine?.approx
          ? `${text} · ${totalLine.charge}`
          : text
  // Под итогом: «банк спишет рубли» — только где оплата на сайте; в страну
  // через менеджера сумму и способ оплаты называет он (`totalNote`).
  const note = viaManager ? 'manager' : totalNote(country, currency !== SHOP_CURRENCY)

  // Расчёт не даёт оформить: нет остатка — «нет в наличии: …», снято —
  // «сняты с продажи: …»; позиции не названы — общий текст.
  const issueText: React.ReactNode =
    issues && (issues.stock.length || issues.gone.length) ? (
      <>
        {/* «Нет в наличии: Ресницы (осталось 2 шт.)» — сколько можно заказать,
            когда админка назвала остаток (пачка 10г, Н5). */}
        {issues.stock.length ? withItems(c.errStockItems, issues.stock, fresh ? stockLeft(fresh.issues, items) : undefined) : null}
        {issues.stock.length && issues.gone.length ? ' ' : null}
        {issues.gone.length ? withItems(c.errGoneItems, issues.gone) : null}
      </>
    ) : (
      c.errStock
    )

  // Расчёт не пришёл — это не отказ заказа: `errNetwork` говорит о повторной
  // отправке заказа, которой здесь не было.
  // Магазин не подтвердил названные позиции (третье ревью 9а8) — называем их: без
  // свежего расчёта заказ не уходит, и покупательнице нужно знать, что убрать.
  const quoteText =
    quoteError === 'upstream'
      ? badSlugs.length
        ? withItems(c.errQuoteItems, badSlugs)
        : c.errQuote
      : errorText(quoteError, quoteWait)
  // Отвергнутый промокод — у кнопки после нажатия: почему заказ не уходит и
  // что делать (A-08); до нажатия причина стоит под полем промокода.
  const notice = sendError
    ? errorText(sendError, sendWait)
    : submitted && unreadPending
      ? c.partialSend
      : quoteError
        ? quoteText
        : submitted && promoRefusedText
          ? promoRefusedText
          : block === 'stock'
            ? issueText
            : block === 'delivery-limit'
              ? c.deliveryTooBig
              : block === 'delivery'
                ? c.deliveryUnknown
                : ''

  // Рядом с отказом — то, чем его снять: контакты и путь в корзину (`noticeHelp`).
  const help = noticeHelp({
    send: sendError,
    quote: quoteError,
    // Говорим об остатке — путь в корзину; о доставке — контакты и менеджер.
    deliveryUnknown: block === 'delivery' || block === 'delivery-limit',
    outOfStock: block === 'stock',
    named: badSlugs.length > 0,
  })

  // Вариант позиции словами: «11 мм · C». Тот же — в составе заказа и в письме
  // менеджеру. Неуказанного в админке в нём нет: «микс 8–14 мм», а не
  // «микс 8–14 мм · —»; не указано ничего — пустая строка.
  const variantText = (l: (typeof rows)[number]) =>
    l.info ? variantLabel(formatLength(l.info.length, lang), l.info.curl) : l.variant

  /*
    Письмо менеджеру — с тем, что покупатель уже собрал: страна, позиции,
    промокод. Имя, телефон и адрес он допишет сам, приглашение — последней
    строкой. Переводы строк — CRLF, как велит mailto (RFC 6068); пробелы
    кодируются как %20, а не «+», иначе почтовик покажет плюсы.
  */
  const mailHref = (() => {
    if (!contacts.email) return null
    const body = [
      c.manual.intro.replace('{country}', here ? countryTo(here, lang) : country),
      '',
      ...rows.map((l) => {
        const variant = variantText(l)
        return `${l.product.name[lang]}${variant ? ` — ${variant}` : ''} × ${l.qty}`
      }),
      ...(appliedPromo ? ['', `${t.cart.promo}: ${appliedPromo}`] : []),
      '',
      c.manual.ask,
      '',
    ].join('\r\n')
    const subject = c.manual.subject.replace('{country}', here?.name[lang] ?? country)
    return `mailto:${contacts.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
  })()

  // Промокод уходит в расчёт кнопкой «Применить» или Enter в поле. Хранится
  // с корзиной — любой: действует ли он, ответит расчёт админки. Пустое поле
  // снимает промокод. Регистр не трогаем (A-10, `promoInputCode`).
  //
  // Второй код поверх действующего — не вытесняет его молча: на заказ один
  // промокод, и покупательница решает, какой (пачка 16, `promoSwap`).
  const applyPromoInput = () => {
    setPromoNudge(false)
    const current = promoSwap(promoInput, appliedPromo, promoNow)
    if (current) {
      setSwapAsk({ next: promoInputCode(promoInput), current })
      return
    }
    setSwapAsk(null)
    applyPromo(promoInput)
  }
  // «Убрать»: заказ оформится без кода. Кнопка с фокусом сейчас исчезнет —
  // фокус в поле промокода.
  const dropPromo = () => {
    clearPromo()
    document.getElementById('co-promo')?.focus()
  }

  return (
    <section className="wrap sec">
      <h1 className="t-h2">{c.title}</h1>
      <p className="t-lead t-muted mt-4 max-w-xl">{c.lead}</p>
      <Link href={`/${lang}/cart`} className="lnk tap t-label t-muted mt-4 inline-block">
        {c.back}
      </Link>
      {unreadLines.length ? (
        <p className="t-label mt-6 max-w-xl" role="status">
          {c.partialSend}
        </p>
      ) : null}

      {/* До lg — одна колонка `grid-cols-1`, то есть minmax(0, 1fr). Без неё
          колонка росла по самому широкому содержимому: поле промокода в
          арабском шрифте раздвигало страницу на 390 до 522 px. */}
      <form
        id="co-form"
        noValidate
        onSubmit={submit}
        className="mt-10 grid grid-cols-1 gap-12 lg:grid-cols-12 lg:gap-[var(--col-gap)]"
      >
        <div className="min-w-0 lg:col-span-7">
          {/* ─── Контакты ─── */}
          {!manager ? (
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
                    error={shows('email') || (sendError === 'invalid' && sendField === 'email' ? c.badEmail : '')}
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                  />
                </div>
              </div>
            </fieldset>
          ) : null}

          {/* ─── Доставка ─── */}
          {/* `min-w-0`: у fieldset по умолчанию `min-inline-size: min-content`,
              и самая длинная строка внутри раздвигала всю колонку формы —
              в Москве страница становилась шире 390 px. */}
          <fieldset className={`min-w-0${!manager ? ' mt-12 border-t border-[var(--color-rule)] pt-8' : ''}`}>
            <legend className="t-h3">{c.delivery}</legend>

            {/* Страна — здесь же, а не только в подвале: от неё зависят
                подсказки городов и то, оформляется ли заказ на сайте. Смена
                сбрасывает город и пункт выдачи (см. `Place`). В подписи —
                одно название, как в подвале: валюту можно сменить в шапке, и
                «Россия · RUB» рядом с ценами в AED читалось противоречием (П3, З-5). */}
            <div className="mt-6 max-w-md">
              <Select
                label={t.cart.country}
                block
                boxed
                value={country}
                onChange={setCountry}
                options={COUNTRIES.map((x) => ({ value: x.code, label: x.name[lang] }))}
              />
            </div>

            {!manager ? (
              <>
                <div className="mt-8 flex flex-col gap-px">
                  <Choice
                    name="co-method"
                    checked={delivery === 'courier'}
                    onChange={() => switchMethod('courier')}
                    title={c.courier}
                  />
                  <Choice
                    name="co-method"
                    checked={delivery === 'pvz'}
                    onChange={() => switchMethod('pvz')}
                    title={c.pvz}
                  />
                </div>

                {/* Город с подсказками СДЭК: вместе с названием приходит код, по
                    которому считается доставка и находятся пункты выдачи. Без
                    выбора из списка заказ не оформить — «такого города нет» и
                    «список не загрузился» видны сразу, «выберите из списка» — как
                    прочие ошибки формы, после ухода из поля. */}
                <div
                  className="relative mt-8 max-w-md"
                  // Уход фокуса из поля и из списка закрывает список. Нажатие на
                  // подсказку фокус из поля не уводит (onMouseDown ниже), а Tab
                  // на подсказку уводит внутрь этого же блока: в обоих случаях
                  // список остаётся, и выбор успевает сработать.
                  onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget)) setListOpen(false)
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== 'Escape' || !suggestions.length) return
                    e.preventDefault()
                    setListOpen(false)
                    document.getElementById('co-city')?.focus()
                  }}
                >
                  <Field
                    id="co-city"
                    label={c.city}
                    hint={c.cityHint.replace('{city}', example)}
                    placeholder={example}
                    value={cityInput}
                    onChange={(v) => {
                      // Любая правка снимает выбор: код был у выбранного
                      // названия, а не у того, что получилось теперь.
                      setPlace((p) => typeCity(placeIn(p, country), v))
                      setListOpen(true)
                    }}
                    onClick={() => setListOpen(true)}
                    // Enter здесь не отправляет заказ: ждут выбора подсказки, а
                    // неявная отправка формы ушла бы с городом, вписанным руками.
                    // Подсветки подсказок стрелками нет — Enter ничего не делает.
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.preventDefault()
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
                        // Нажатие увело фокус из поля, и оно стало «тронутым»:
                        // вместе с пришедшими подсказками сразу краснело бы
                        // «Выберите город из списка» — ровно когда покупатель
                        // выбирает. Фокус — обратно в поле (кнопка сейчас
                        // исчезнет), ошибка — после ухода из него.
                        setTouched((prev) => ({ ...prev, city: false }))
                        setQuiet((prev) => ({ ...prev, city: true }))
                        // Подсказки и просили: на телефоне нажатие на кнопку
                        // фокуса ей не даёт, и уход из поля закрыл бы список.
                        setListOpen(true)
                        document.getElementById('co-city')?.focus()
                      }}
                    >
                      {c.status.retry}
                    </button>
                  ) : null}
                  {suggestions.length ? (
                    // Под подписью и ошибкой поля, а не поверх них: раньше список
                    // стоял на 4.5rem от верха и закрывал «выберите город из списка».
                    <ul className="pick-list">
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
                              // Двойник того же региона среди подсказок — в поле и район.
                              setPlace((p) => pickCity(placeIn(p, country), item, suggestions))
                              setListOpen(false)
                              // С клавиатуры (Tab на подсказку, Enter) фокус стоял
                              // на кнопке, которая сейчас исчезнет, — возвращаем в поле.
                              document.getElementById('co-city')?.focus()
                            }}
                          >
                            {cityLabel(item)}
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
                    {/* Где выбирать не из чего, рядом с причиной — действие, и
                        на него уходит фокус по «Оформить» (`#co-pvz`): курьер
                        для города без пунктов, повтор для несработавшего
                        запроса. Вторую красную строку «выберите пункт» под
                        «пунктов нет» не пишем. */}
                    {pvzNow === 'city' ? (
                      <p className="t-nav mt-2">{c.pvzNoCity}</p>
                    ) : pvzNow === 'loading' ? (
                      <p id="co-pvz" tabIndex={-1} className="t-nav mt-2" aria-live="polite">
                        {c.pvzLoading}
                      </p>
                    ) : pvzNow === 'failed' ? (
                      <>
                        <p className="t-nav mt-2">{pvzData?.wait ? rateText(pvzData.wait) : c.pvzFailed}</p>
                        <button
                          id="co-pvz"
                          type="button"
                          className="lnk tap t-label mt-2"
                          onClick={() => {
                            setPvzData(null)
                            setPvzTry((n) => n + 1)
                          }}
                        >
                          {c.status.retry}
                        </button>
                        {/* Пункты не загрузились — не тупик: курьеру нужен только
                            город и адрес (Н6). */}
                        <button
                          type="button"
                          className="lnk tap t-label mt-2 ms-4"
                          onClick={() => {
                            flushSync(() => switchMethod('courier'))
                            document.getElementById('co-address')?.focus()
                          }}
                        >
                          {c.toCourier}
                        </button>
                      </>
                    ) : pvzNow === 'empty' ? (
                      <>
                        <p className="t-nav mt-2">{c.pvzEmpty}</p>
                        <button
                          id="co-pvz"
                          type="button"
                          className="lnk tap t-label mt-2"
                          onClick={() => {
                            // Кнопка с фокусом сейчас исчезнет — фокус уходит в
                            // адрес, который теперь и нужно заполнить. flushSync:
                            // поле должно появиться до вызова focus(). Пустое оно
                            // не краснеет сразу — см. `switchMethod`.
                            flushSync(() => switchMethod('courier'))
                            document.getElementById('co-address')?.focus()
                          }}
                        >
                          {c.toCourier}
                        </button>
                      </>
                    ) : (
                      // Поиск и показ по страницам — свои у каждого города: `key`.
                      <PvzList
                        key={city.code}
                        lang={lang}
                        points={points}
                        value={pvzCode}
                        labelId="co-pvz-label"
                        onPick={(code) => {
                          setPlace((p) => ({ ...placeIn(p, country), pvzCode: code }))
                          setTouched((prev) => ({ ...prev, pvz: true }))
                        }}
                      />
                    )}
                    {pvzNow === 'pick' && shows('pvz') ? (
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
              </>
            ) : (
              /* Заказ через менеджера: в страну без онлайн-оплаты и СДЭК или
                 по выбору покупательницы. Ни адреса, ни способа доставки, ни
                 оплаты — заявка с корзиной уходит в админку, менеджер свяжется
                 и предложит способ оплаты и доставки. Почту России не обещаем:
                 её у магазина нет. Письмо с корзиной — если заявка не ушла. */
              <ManagerOrderForm
                lang={lang}
                country={country}
                countryLabel={here ? countryTo(here, lang) : country}
                subject={c.manual.subject.replace('{country}', here?.name[lang] ?? country)}
                chosen={served}
                onBack={() => setViaManager(false)}
                lines={rows.map((l) => ({
                  slug: l.product.slug,
                  sku: l.variant,
                  name: l.product.name[lang],
                  variant: variantText(l),
                  qty: l.qty,
                }))}
                contacts={contacts}
                mailHref={mailHref}
                name={name}
                setName={setName}
                phone={phone}
                setPhone={setPhone}
                email={email}
                setEmail={setEmail}
                promo={appliedPromo}
                onAccepted={forgetBuyer}
              />
            )}
          </fieldset>

          {/* ─── Оплата ─── */}
          {!manager ? (
            <fieldset className="mt-12 border-t border-[var(--color-rule)] pt-8">
              <legend className="t-h3">{chooseOption ? c.payHow : c.payment}</legend>
              {/* Онлайн или при получении — решает магазин настройкой. Чем платить
                  онлайн, выбирает покупатель, но только когда есть из чего:
                  радиокнопка из одного пункта обещала бы выбор, которого нет, —
                  тогда способ просто назван. Списка нет вовсе (старая админка,
                  модуль оплаты выключен) — пишем, как до выбора, без имени
                  сервиса: какой откроется, решит админка. */}
              {noOnline ? (
                // Онлайн-оплаты у страны нет: «Перейти к оплате» вело бы в
                // тупик. Заказ оформляется, оплату магазин обсудит сам.
                <>
                  <p className="t-nav mt-4">{c.paymentNone}</p>
                  <p className="t-label t-muted mt-2 max-w-xl">{c.paymentNoneNote}</p>
                </>
              ) : chooseOption ? (
                // Как будете платить: рубли или валюта (пачка 11). Сумма в
                // валюте — под каждым вариантом, до перехода к оплате.
                <>
                  <PayOptionChoice
                    lang={lang}
                    name="co-pay"
                    options={optList}
                    value={optionId}
                    onChange={setOption}
                    rubTotal={fresh ? fresh.grandTotal : null}
                    foreign={fresh?.foreign}
                    className="mt-6"
                    disabled={sending}
                  />
                  {optionMoved ? (
                    <p className="t-label mt-4 max-w-xl" role="status">
                      {c.payOptions.moved}
                    </p>
                  ) : null}
                  <p className="t-label t-muted mt-4 max-w-xl">{c.payOptionsNote}</p>
                </>
              ) : choosePay ? (
                <>
                  <PaymentChoice
                    lang={lang}
                    name="co-pay"
                    providers={payList.providers}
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
              {/* Явный выбор «через менеджера» (Т2, Т8): нет карты российского
                  банка, а иностранной оплаты магазин не включил, — или просто
                  удобнее договориться. Заявка вместо заказа, корзина та же. */}
              <div className="mt-8 border-t border-[var(--color-rule)] pt-6">
                {/* «Нет карты российского банка?» — только где других карт нет:
                    рядом с иностранными картами и при оплате на месте — общий
                    вопрос (ревью сдачи, М-10). */}
                <p className="t-label t-muted max-w-xl">
                  {online && !noOnline && !foreignShown(optList)
                    ? MANAGER_ORDER_UI[lang].offer
                    : MANAGER_ORDER_UI[lang].offerOther}
                </p>
                <button
                  type="button"
                  className="btn btn-ghost mt-4"
                  disabled={sending}
                  onClick={() => {
                    flushSync(() => setViaManager(true))
                    // Заявка встаёт выше кнопки (на месте адреса): фокус и экран —
                    // к её заголовку, иначе на телефоне видна середина формы.
                    const title = document.getElementById('mo-title')
                    title?.focus({ preventScroll: true })
                    title?.scrollIntoView({ block: 'center' })
                  }}
                >
                  {MANAGER_ORDER_UI[lang].offerButton}
                </button>
              </div>
            </fieldset>
          ) : null}
        </div>

        {/* ─── Итоги ─── */}
        <aside className="min-w-0 lg:col-span-5 lg:sticky lg:top-28 lg:self-start">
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
                      <PhotoBlank compact />
                    )}
                  </span>
                  <span className="flex items-start justify-between gap-3">
                    <span>
                      <span className="t-label block">{l.product.name[lang]}</span>
                      <span className="t-label t-muted block pt-1">
                        {variantText(l) ? `${variantText(l)} · ${l.qty}` : `× ${l.qty}`}
                      </span>
                    </span>
                  </span>
                </li>
              ))}
              {/* Не загрузились — заглушкой: в заказ не войдут, но убрать их
                  можно отсюда же (пачка 9а++). */}
              {unreadLines.map((l) => (
                <UnreadLine
                  key={`unread-${l.id}-${l.variant}`}
                  compact
                  line={l}
                  note={c.unreadRow}
                  removeLabel={t.cart.remove}
                  onRemove={() => remove(l.id, l.variant)}
                />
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
                  // Длиннее кода в админке не бывает (`PROMO_MAX`).
                  maxLength={PROMO_MAX}
                  onChange={(e) => setPromoInput(e.target.value)}
                  // Enter применяет код, а не отправляет заказ: неявная отправка
                  // формы оформила бы заказ без только что введённого кода (A-07).
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
                    e.preventDefault()
                    applyPromoInput()
                  }}
                  aria-invalid={promoNudge && promoWaiting}
                  aria-describedby={promoNudge && promoWaiting ? 'co-promo-pending' : undefined}
                  className="t-nav min-w-0 flex-1 border border-[var(--color-rule)] bg-transparent px-3 py-3 uppercase"
                />
                <button type="button" className="btn px-5" onClick={applyPromoInput}>
                  {t.cart.promoApply}
                </button>
              </div>
              {swapShown ? (
                <div className="t-label pt-2" role="status">
                  <p>{t.cart.promoOne.replace('{code}', swapAsk.current)}</p>
                  <p className="flex flex-wrap gap-x-4">
                    {/* `t-label` — прописными, как текст строки: кнопка их не наследует. */}
                    <button
                      id="co-promo-swap"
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
                        setPromoInput(appliedPromo)
                        setSwapAsk(null)
                      }}
                    >
                      {t.cart.promoKeep.replace('{code}', swapAsk.current)}
                    </button>
                  </p>
                </div>
              ) : promoNudge && promoWaiting ? (
                <p id="co-promo-pending" className="t-label pt-2" style={{ color: 'var(--color-sale)' }}>
                  {c.promoPending}
                </p>
              ) : null}
              {/* Применённый код и что о нём ответила админка. Сбой расчёта
                  здесь не повторяем: он написан у кнопки, с «Попробовать ещё
                  раз». Цветная плашка — только у применённого кода. */}
              {promoNow.kind !== 'none' && promoNow.kind !== 'failed' ? (
                <p className="t-label pt-2 flex flex-wrap items-center gap-x-2 gap-y-1" aria-live="polite">
                  <span
                    className={`badge${promoNow.kind === 'applied' ? ' badge-sale' : ' border border-[var(--color-rule)]'}`}
                  >
                    {promoNow.kind === 'applied' ? promoNow.code : appliedPromo}
                  </span>
                  <span style={promoNow.kind === 'refused' ? { color: 'var(--color-sale)' } : undefined}>
                    {promoNote(promoNow)}
                  </span>
                  {/* `t-label` — прописными, как текст строки: кнопка их не наследует. */}
                  <button id="co-promo-drop" type="button" className="lnk t-label t-muted" onClick={dropPromo}>
                    {t.cart.remove}
                  </button>
                </p>
              ) : null}
            </div>

            <dl className="mt-8 flex flex-col gap-2" aria-busy={busy}>
              <Row label={t.cart.subtotal} value={quote ? money(quote.itemsTotal) : '—'} />
              {discountQuote && discountQuote.discountTotal > 0 ? (
                <Row label={t.cart.promo} value={`− ${money(discountQuote.discountTotal)}`} accent />
              ) : null}
              <Row label={t.cart.shipping} value={deliveryText} />
            </dl>

            <hr className="hr my-5" />
            {/* Итог — только расчёт на текущий выбор: пока новый не пришёл,
                здесь «Считаем…», а не прежняя сумма. Не вошла доставка —
                так и подписано. Цены на витрине не в рублях — итог с
                доставкой назван «К оплате»: это сумма списания, а под ней
                та же сумма справочно и кто пересчитает рубли. */}
            <div className="flex items-baseline justify-between gap-4">
              <span className="t-h3">
                {!totalHasDelivery(line)
                  ? t.cart.totalNoShipping
                  : currency !== SHOP_CURRENCY && !inCurrency
                    ? c.toPay
                    : t.cart.total}
              </span>
              <span className="t-h3" aria-live="polite">
                {totalLine ? totalLine.charge : quoteError ? '—' : c.recalc}
              </span>
            </div>
            {/* «Итого» — по тому, что уйдёт в заказ: незагрузившихся в нём нет. */}
            {unreadLines.length ? (
              <p className="t-label t-muted pt-2 text-end">{t.cart.partialTotal}</p>
            ) : null}
            {/* Вариант в валюте (пачка 11): «К оплате» — в ней, с подписью курса.
                До выбора города итог без доставки — и строки нет: сумма под
                вариантом в блоке оплаты подписана тем же итогом. */}
            {inCurrency && inCurrencyText && chargeOnButton(line) ? (
              <>
                <div className="flex items-baseline justify-between gap-4 pt-3">
                  <span className="t-h3">{c.toPay}</span>
                  <span className="t-h3">
                    <bdi>{inCurrencyText}</bdi>
                  </span>
                </div>
                {inCurrency.rate ? (
                  <p className="t-label t-muted pt-2 text-end">
                    {rateCaption(lang, inCurrency.currency, inCurrency.rate)}
                  </p>
                ) : null}
              </>
            ) : null}
            {totalLine?.approx && !inCurrency ? (
              <p className="t-label t-muted pt-2 text-end">{c[approxKey(rateKind(currency, rates))].replace('{sum}', totalLine.approx)}</p>
            ) : null}
            {note === 'manager' ? (
              <p className="t-label t-muted pt-2">{c.managerNote}</p>
            ) : note === 'bank' && !inCurrency ? (
              <p className="t-label t-muted pt-2">{c.currencyNote.replace('{cur}', currency)}</p>
            ) : null}

            {/* Пока идёт расчёт, кнопка так и подписана: нажатие в это время
                заказ не отправит. `aria-disabled`, а не `disabled`: погашенная
                кнопка выбросила бы из себя фокус клавиатуры. */}
            {!manager ? (
              <button
                type="submit"
                className="btn mt-6 w-full"
                disabled={sending}
                aria-disabled={!sending && calculating ? true : undefined}
              >
                {sending
                  ? c.sending
                  : calculating
                    ? line.kind === 'pending'
                      ? c.calcDelivery
                      : c.recalc
                    : withCharge(online && !noOnline ? c.submitPay : c.submit)}
              </button>
            ) : null}

            {/* Отказ сервера и его причина — словами и вслух: на монохромной
                витрине смена состояния иначе остаётся незамеченной. Сбой
                расчёта повторяется отсюда же. */}
            <p
              className="t-label pt-3"
              style={notice ? { color: 'var(--color-sale)' } : undefined}
              aria-live="polite"
            >
              {notice}
            </p>
            {help.cart ? (
              <Link href={`/${lang}/cart`} className="lnk tap t-label mt-2 inline-block">
                {c.back}
              </Link>
            ) : null}
            {help.contacts && !manager ? <SellerContacts lang={lang} contacts={contacts} className="mt-4" /> : null}
            {unreadPending && !manager ? (
              // Согласие и сразу отправка: форма проверит поля, как обычно.
              // flushSync — согласие должно быть в отрисовке до отправки.
              <span className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
                <button
                  id="co-without"
                  type="button"
                  className="lnk tap t-label"
                  onClick={() => {
                    flushSync(() => setWithoutUnread(unreadKey))
                    // `requestSubmit` нет в Safari до 16 — там нажимаем саму
                    // кнопку отправки: та же проверка полей и тот же `submit`.
                    const form = document.getElementById('co-form') as HTMLFormElement | null
                    if (typeof form?.requestSubmit === 'function') form.requestSubmit()
                    else form?.querySelector<HTMLButtonElement>('button[type="submit"]')?.click()
                  }}
                >
                  {c.sendWithout}
                </button>
                <button type="button" className="lnk tap t-label t-muted" onClick={reload}>
                  {t.cart.refresh}
                </button>
              </span>
            ) : canRetry ? (
              <button type="button" className="lnk tap t-label mt-2" onClick={retryQuote}>
                {c.status.retry}
              </button>
            ) : null}

            {/* Условия, с которыми соглашаются, — в новой вкладке: форма заказа
                живёт в памяти страницы, и переход стёр бы набранное. */}
            {!manager ? (
              <>
                <p className="t-label t-muted pt-3">{c.agree}</p>
                <p className="t-label t-muted flex flex-wrap gap-x-4 pt-1">
                  {(
                    [
                      ['delivery', t.footer.delivery],
                      ['returns', t.footer.returns],
                      ['privacy', t.footer.privacy],
                    ] as const
                  ).map(([slug, label]) => (
                    <a key={slug} href={`/${lang}/info/${slug}`} target="_blank" rel="noopener noreferrer" className="lnk tap">
                      {label}
                    </a>
                  ))}
                </p>
              </>
            ) : null}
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
  onKeyDown,
  onClick,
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
  /** Только для однострочного поля: в поле «Город» Enter не отправляет форму. */
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>
  /** Только для однострочного поля: нажатие на «Город» снова открывает подсказки. */
  onClick?: React.MouseEventHandler<HTMLInputElement>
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
          onKeyDown={onKeyDown}
          onClick={onClick}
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
