/**
 * Строки интерфейса. Единственный источник текста.
 *
 * Три языка заданы клиентом: английский, русский, арабский.
 * Арабские строки — обычный литературный арабский, без транслитерации.
 * Всё, что выглядит как `— СЛОВО —`, — намеренная дыра под данные клиента.
 */

import type { Locale, PluralForms } from './i18n'
import type { PromoReason } from './checkout-pay'
import type { StatusNames } from './checkout'

export const BRAND = 'GLASS'
export const BRAND_SUB = 'OWM'

/**
 * Изготовитель. Юридическое имя не переводится и не склоняется: во всех трёх
 * витринах стоит ровно так, как в документах.
 */
export const MAKER = 'ИП Лелари Светлана Витальевна'

/**
 * Внешние площадки бренда.
 *
 * Инстаграм назван в брифе действующей площадкой — до сих пор на него не вело
 * ни одной ссылки. Ссылка одна и живёт здесь, а не в разметке футера: смена
 * аккаунта не должна быть правкой вёрстки.
 */
export const SOCIAL = [
  { name: 'Instagram', href: 'https://www.instagram.com/glass.eyelashes/' },
] as const

/** Прайс от клиента не получен. Ноль в данных — это дыра, а не «бесплатно». */
export const PRICE_BLANK: Record<string, string> = {
  ru: '— ЦЕНА —',
  en: '— PRICE —',
  ar: '— السعر —',
}

/** Продавец, как его показывает витрина. `null` — поле в админке пустое. */
export type Seller = {
  phone: string | null
  email: string | null
  address: string | null
  /** Одной строкой, как в оферте: «ИП …, ОГРНИП …, ИНН …». */
  legal: string | null
  /** Юридический адрес — им подписан оператор персональных данных. */
  legalAddress: string | null
}

/**
 * Реквизиты продавца — запасные. Живой источник — админка («Реквизиты и
 * контакты», `lib/admik-seller.ts`): владелица правит их там. Эти значения
 * показываются, только когда админка не ответила, поэтому здесь последние
 * известные, а не первые полученные.
 *
 * Получены от клиента 05.10.2026 и до 12.10.2026 жили только в собранных
 * страницах на сервере: их подставлял `patch-contacts.sh` поверх заглушек.
 * 22.10.2026 владелица сменила почту в админке, а сайт показывал старую —
 * отсюда переезд источника в админку.
 * Юридические данные не переводятся: один набор на все локали.
 */
export const SELLER: Seller = {
  phone: '+7 965 509-20-49',
  email: 'info@glassowm.com',
  address: '350087, Краснодарский край, г. Краснодар, ул. 1-го Мая, д. 532/1, кв. 3',
  legal: 'ИП Лелари Светлана Витальевна, ОГРНИП 322237500131236, ИНН 667102570247',
  legalAddress:
    '350087, Российская Федерация, Краснодарский край, г. Краснодар, ул. 1-го Мая, д. 532/1, кв. 3',
}

/**
 * Подставляет продавца в текст с метками `{legal}`, `{legalAddress}`, `{email}`.
 * Тексты собираются при загрузке модуля, а продавец приходит из админки при
 * отрисовке страницы — поэтому в тексте метка, а не значение. Пустое поле
 * печатается заглушкой: дыру должно быть видно.
 */
export function fillSeller(text: string, s: Seller): string {
  return text
    .replaceAll('{legal}', s.legal ?? BLANKS.inn)
    .replaceAll('{legalAddress}', s.legalAddress ?? s.address ?? BLANKS.address)
    .replaceAll('{email}', s.email ?? BLANKS.email)
}

/**
 * Подставляет порог бесплатной доставки в текст «Доставка и оплата» (метка
 * `{free}`). Порог владелица задаёт в админке, и витрина читает его оттуда
 * (`getFreeDelivery`); `sum` — он же, уже оформленный суммой. Порога нет
 * (выключен, админка не ответила) — фразы нет вовсе: число за магазин не
 * выдумываем.
 */
export function fillFree(text: string, lang: Locale, sum: string | null): string {
  return text.replaceAll('{free}', sum ? ` ${CONTENT[lang].info.delivery.free.replace('{sum}', sum)}` : '')
}

/** Способ онлайн-оплаты, как его видит покупатель: название и строка под ним. */
export type ProviderText = { title: string; note: string }

/**
 * Название и пояснение способа оплаты по коду провайдера админки.
 *
 * Новый провайдер может появиться в админке раньше, чем его название здесь, —
 * тогда покупатель видит нейтральное «Онлайн-оплата», а не код вроде
 * `yookassa`. Проверка `hasOwn`, а не просто поиск по ключу: код по форме
 * может оказаться и `constructor`, и тогда из словаря достался бы не текст.
 */
export function providerText(lang: Locale, code: string): ProviderText {
  const c = CONTENT[lang].checkout
  return Object.hasOwn(c.providers, code)
    ? c.providers[code as keyof typeof c.providers]
    : c.providerOther
}

export const BLANKS = {
  phone: '— ТЕЛЕФОН —',
  email: '— EMAIL —',
  address: '— АДРЕС —',
  inn: '— РЕКВИЗИТЫ —',
  /** Значение, которого у нас нет: материал, сертификат, порядок возврата. */
  data: '— ДАННЫЕ —',
  /** Срок доставки. Считает перевозчик по адресу, у нас его нет. */
  term: '— СРОК —',
  /** Настоящий отзыв покупателя. Выдумывать отзывы бриф запрещает прямо. */
  review: '— ОТЗЫВ —',
} as const

type Dict = {
  meta: { title: string; description: string }
  nav: {
    shop: string
    lashes: string
    care: string
    tools: string
    about: string
    /** Ссылка для клавиатуры: перепрыгнуть шапку и меню, попасть сразу в текст. */
    skip: string
    search: string
    searchHint: string
    cart: string
    favorites: string
    menu: string
    close: string
    account: string
  }
  home: {
    marquee: string
    /** Верхняя полоса: с чего бренд начинает знакомство. Не со скидки. */
    announce: string
    heroLine: string
    heroNote: string
    heroCta: string
    bestTitle: string
    newTitle: string
    categoriesTitle: string
    editorialTitle: string
    editorialBody: string
    editorialCta: string
    all: string
  }
  /**
   * Продающая структура главной, присланная клиентом: желание → продукт →
   * образы → результат → качество → доверие → выбор → покупка.
   * Порядок ключей повторяет порядок блоков на странице.
   */
  blocks: {
    featureKicker: string
    featureCta: string
    looksTitle: string
    looks: { name: string; effect: string; spec: string }[]
    realTitle: string
    realNote: string
    realSteps: string[]
    whyTitle: string
    why: { title: string; body: string }[]
    baTitle: string
    baNote: string
    baBefore: string
    baAfter: string
    collectionsTitle: string
    collectionsNote: string
    reviewsTitle: string
    reviewsNote: string
    stepsTitle: string
    steps: { title: string; body: string }[]
    trustTitle: string
    trustNote: string
    trust: { title: string; body: string }[]
    finalTitle: string
    finalCta: string
    /** Подбор по длине и изгибу внутри блока образов. */
    finderTitle: string
    /** Заголовок того же подбора, когда он стоит отдельной секцией каталога. */
    finderExact: string
    /** Кнопка «положить всё нужное сразу» в блоке про нанесение. */
    kitCta: string
    kitDone: string
  }
  info: {
    about: {
      title: string
      lead: string
      /** Строка бренда о себе. Стоит между заголовком и текстом, набором крупнее. */
      claim: string
      body: string[]
    }
    contacts: { title: string; lead: string; phone: string; address: string }
    delivery: {
      title: string
      lead: string
      /** В последнем абзаце метка `{free}` — фраза `free` с порогом из админки или пусто (`fillFree`). */
      body: string[]
      /** Порог бесплатной доставки: `{sum}` — сумма товаров. */
      free: string
      /** Способы доставки таблицей: чем везут, куда, за сколько и почём. */
      methodsTitle: string
      methodsCols: { name: string; zone: string; time: string; cost: string }
      methods: { name: string; zone: string; time: string; cost: string }[]
    }
    returns: { title: string; lead: string; body: string[] }
    privacy: { title: string; lead: string; body: string[] }
  }
  notFound: { title: string; note: string; cta: string; home: string }
  catalog: {
    title: string
    filters: string
    sort: string
    sortPopular: string
    sortPriceUp: string
    sortPriceDown: string
    sortNew: string
    reset: string
    apply: string
    found: string
    empty: string
    emptyHint: string
    inStock: string
    outOfStock: string
    availability: string
    /** Подпись кнопки возврата к началу списка. Читается только с экрана. */
    toList: string
    price: string
    category: string
    length: string
    curl: string
    volume: string
    from: string
    to: string
    breadcrumbs: string
    /** Подпись под заголовком раздела: что вообще лежит в каталоге. */
    lead: string
    /** «21 позиция» — формы слова, выбор формы делает Intl.PluralRules. */
    items: PluralForms
    /** Заголовок ряда снятых фильтров. */
    active: string
    /** Что делает крестик на чипе выбранного фильтра. */
    removeFilter: string
    /** Ряд входов в категории под заголовком раздела. */
    sections: string
    /** Админка не ответила: каталога нет, и это надо сказать словами. */
    offline: string
    offlineHint: string
  }
  product: {
    add: string
    added: string
    unavailable: string
    description: string
    specs: string
    delivery: string
    care: string
    related: string
    gallery: string
    zoom: string
    prev: string
    next: string
    photoBlank: string
    variant: string
    sku: string
    /**
     * Под ценой не в рублях: сколько спишут на самом деле. `{sum}` — цена
     * прайса в рублях; цена над ней — справочная, со знаком «≈» (аудит E-18).
     */
    rubPrice: string
    /** Лента истории просмотра в карточке товара. */
    recent: string
    /** Заголовок секции с раскрывающимися блоками: не дублирует «Описание». */
    about: string
    /** Как наносить и снимать. Данные бренда, только у ресниц. */
    usage: string
    usageBody: string[]
    /** Предупреждение бренда: клей продаётся отдельно. */
    noGlue: string
    specMaterial: string
    specMaterialValue: string
    specSkin: string
    specSkinValue: string
    specCountry: string
    specCountryValue: string
    specMaker: string
  }
  /** Избранное: страница со списком отмеченных товаров. */
  favorites: {
    title: string
    lead: string
    empty: string
    emptyHint: string
  }
  cart: {
    title: string
    empty: string
    toShop: string
    item: string
    qty: string
    remove: string
    promo: string
    promoApply: string
    promoOk: string
    /**
     * Код действует, а скидки в расчёте пока нет: «бесплатная доставка» админка
     * применяет, только когда доставка выбрана и платная.
     */
    promoLater: string
    subtotal: string
    shipping: string
    shippingFree: string
    /** Корзина доставку не считает: город спрашивают на оформлении. */
    shippingLater: string
    total: string
    /** «Итого», в которое доставка не вошла: в корзине и до выбора города. */
    totalNoShipping: string
    checkout: string
    country: string
    /** Доставка в страну, куда заказ пока принимает менеджер: на сайте её не считаем. */
    shippingManual: string
    /** Пока прайса нет, суммы не считаются — эта строка объясняет почему. */
    pricePending: string
  }
  /**
   * Оформление заказа. Суммы в этом разделе приходят от сервера — витрина их
   * не считает, поэтому и строк вида «итого по корзине» здесь нет: берутся те
   * же, что в корзине.
   */
  checkout: {
    title: string
    lead: string
    back: string
    contacts: string
    name: string
    email: string
    emailHint: string
    phone: string
    phoneHint: string
    delivery: string
    courier: string
    pvz: string
    city: string
    /** `{city}` — пример города в стране покупателя (`cityExample`), по-русски. */
    cityHint: string
    cityEmpty: string
    /**
     * Подсказок нет, а город написан не по-русски: СДЭК знает только кириллицу.
     * `{city}` — пример, как в `cityHint`.
     */
    cityLatin: string
    /** Подсказки городов не загрузились — рядом кнопка повтора. */
    cityFailed: string
    address: string
    pvzTitle: string
    /** Пунктов не показать, пока город не выбран из списка. */
    pvzNoCity: string
    pvzChoose: string
    pvzEmpty: string
    /** Пункты выдачи не загрузились — рядом кнопка повтора. */
    pvzFailed: string
    /** Кнопка в городе без пунктов: переключает на курьера. */
    toCourier: string
    pvzLoading: string
    /** Имя строки поиска пунктов — для экранного диктора. */
    pvzSearch: string
    /** Пустая строка поиска пунктов: что в неё писать. */
    pvzSearchHint: string
    /** `{n}` — сколько пунктов подошло под поиск. */
    pvzFound: string
    pvzNone: string
    /** Поиска нет, показаны не все: `{shown}` из `{total}`. */
    pvzShown: string
    /** «Показать ещё»: `{n}` — сколько добавится. */
    pvzMore: string
    /** Тип пункта под адресом: с сотрудником или постамат. */
    pvzKind: { pvz: string; postamat: string }
    /** Перед станцией метро у пункта: «м. Братиславская, выход №5». Станцию СДЭК пишет по-русски. */
    pvzMetro: string
    comment: string
    commentHint: string
    payment: string
    paymentCod: string
    /** Онлайн-оплата, когда список способов из админки неизвестен. */
    paymentOnline: string
    /** Пояснение под ней — без имени сервиса: какой откроется, решит админка. */
    paymentOnlineNote: string
    /**
     * Под способами оплаты из админки: общее для всех — валюта и где остаются
     * платёжные данные. Ставится и следом за пояснением способа, поэтому
     * начинается не со слова «Оплата» и не говорит «данные карты»: при СБП
     * карты нет, покупатель подтверждает перевод в приложении банка.
     */
    paymentNote: string
    /**
     * Онлайн-оплаты у страны покупателя нет: админка ответила ей пустым
     * списком способов (docs/21 §4 админки). Заказ оформляется, оплату
     * магазин обсудит с покупателем сам.
     */
    paymentNone: string
    paymentNoneNote: string
    /**
     * Способы онлайн-оплаты по коду провайдера админки. Код, которого здесь нет,
     * показывается как `providerOther` — см. `providerText`. Обещать можно
     * только то, что включено у магазина: у Продамуса это карты российских
     * банков и СБП, не «карта любого банка мира».
     */
    providers: { tbank: ProviderText; prodamus: ProviderText }
    providerOther: ProviderText
    /** Кнопка оформления, когда после неё — страница банка. */
    submitPay: string
    summary: string
    gift: string
    recalc: string
    /** Доставка ещё не посчитана: города нет. */
    deliveryWait: string
    /** Расчёт был нужен и не удался — оформить нельзя. */
    deliveryUnknown: string
    /** Кнопка оформления, пока считается доставка выбранного города: нажимать рано. */
    calcDelivery: string
    /**
     * Оплата идёт в рублях, а цены показаны в выбранной валюте: банк спишет
     * рубли и пересчитает их по своему курсу. `{cur}` — код валюты витрины.
     */
    currencyNote: string
    /**
     * Под итогом вместо `currencyNote` — в страну, куда заказ принимает
     * менеджер: оплаты на сайте у неё нет, и «банк спишет рубли» туда неверно.
     */
    managerNote: string
    /** Справочная сумма в валюте витрины под рублёвым итогом. `{sum}` — она, уже со знаком «≈». */
    approx: string
    /** Итог с доставкой, когда цены на витрине не в рублях: сумма списания, а не «итого». */
    toPay: string
    submit: string
    sending: string
    agree: string
    badName: string
    badEmail: string
    badPhone: string
    badCity: string
    badAddress: string
    badPvz: string
    errStock: string
    errInvalid: string
    errUnavailable: string
    errNetwork: string
    /** Расчёт корзины не пришёл. Не `errNetwork`: тот про повторную отправку заказа. */
    errQuote: string
    /** Ручка заказа отказала: страну онлайн не обслуживаем. */
    errCountry: string
    /** Итог заказа 0, а оплата онлайн: платить нечего, заказ не создан. */
    errNothingToPay: string
    /** Приём онлайн-платежей выключен в админке. */
    errPaymentsOff: string
    /** Промокод не прошёл проверку при создании заказа. */
    errPromo: string
    errOff: string
    /**
     * Позиции не хватило остатка (409 `out_of_stock`), и админка назвала её
     * (`issues`, docs/21 §2): `{items}` — названия через запятую.
     */
    errStockItems: string
    /**
     * Почему не принят промокод (`promoReason`, docs/21 §2 админки) — вместо
     * общего `errPromo`, а следом `promoDrop`: оформить можно и без него.
     */
    promoReasons: Record<PromoReason, string>
    promoDrop: string
    /** Доставка выбрана, код действует, а скидки к заказу не дал (доставка и так бесплатна). */
    promoNoGain: string
    /** В поле не тот код, что применён, а «Применить» не нажато — заказ не уходит (A-07). */
    promoPending: string
    /**
     * Пустая корзина или оформление, а в браузере есть свежий заказ (аудит
     * B-07): «Назад» из банка возвращает сюда уже без корзины. `{number}` —
     * номер заказа.
     */
    recent: {
      title: string
      note: string
      open: string
      more: string
    }
    /**
     * Страна, куда заказ пока принимает менеджер (`servedOnline`): вместо формы
     * адреса, доставки и оплаты. `{country}` в `title` и `intro` — название после
     * предлога («в Испанию»), в `subject` — как в списке стран.
     */
    manual: {
      title: string
      note: string
      write: string
      writeNote: string
      subject: string
      intro: string
      ask: string
    }
    done: {
      title: string
      /** Заголовок вместо `title`, когда заказ отменён — любым способом и с любой оплатой. */
      cancelledTitle: string
      number: string
      /** Сумма заказа — в валюте заказа, как её назвала админка. */
      sum: string
      lead: string
      note: string
      track: string
      toShop: string
    }
    status: {
      title: string
      state: string
      payment: string
      shipping: string
      track: string
      city: string
      items: string
      sum: string
      placed: string
      loading: string
      notFound: string
      noToken: string
      retry: string
      /**
       * Ячейка «Оплата» закрытого заказа вместо подписи админки (lib/checkout-pay,
       * `paymentCell`): деньги пришли, а заказ отменён или возвращён — «Ожидает
       * возврата», а не «Оплачен» рядом с «деньги вернём»; возврат отмечен — «Возвращено».
       */
      refundDue: string
      refunded: string
      /**
       * Статусы заказа, оплаты и доставки по коду админки (аудит B-08): её
       * подписи — только по-русски. По-русски здесь те же слова, что у неё
       * (`lib/orders/labels.ts` админки): письмо и страница заказа не спорят.
       */
      codes: StatusNames
    }
    /** Онлайн-оплата: итог после банка и повторная попытка. */
    pay: {
      pay: string
      paying: string
      paid: string
      pending: string
      pendingLong: string
      failed: string
      unpaid: string
      /**
       * Оплату начинали и не закончили — или закончили, а уведомление банка в
       * пути. Без тревоги: так пишем и после «Вернуться в магазин» Продамуса.
       */
      returned: string
      /** Заказ создан, а ссылку на оплату админка не выдала: банка покупатель не видел. */
      notOpened: string
      /**
       * Опрос статуса кончился, а банк так и не подтвердил оплату: без обещания
       * «обновится сам» — его уже никто не выполнит. Рядом кнопка `check`.
       */
      stale: string
      /** Кнопка «Проверить статус» — перечитать заказ и снова ждать банк. */
      check: string
      /**
       * Онлайн-оплаты у страны заказа нет — вместо кнопки «Оплатить».
       * Текст из контракта админки (docs/21 §4).
       */
      unavailable: string
      /** Подпись выбора способа у кнопки «Оплатить». */
      method: string
      /** Заказ отменён, не дождавшись денег (автоотмена админки, docs/21 §2). */
      cancelled: string
      cancelledNote: string
      /**
       * Отменён, а деньги пришли и ещё не возвращены: Продамус возвращает их
       * руками магазина (docs/21 §4, пачка 7). Рядом контакты магазина.
       */
      cancelledRefund: string
      /** Отменён, возврат денег отмечен. */
      cancelledRefunded: string
      /** Отменён заказ без онлайн-оплаты («счётом», при получении). */
      cancelledPlain: string
      /** Заказ возвращён (`status: refunded`), деньги ещё у магазина (`paid`). Рядом контакты магазина. */
      returnRefund: string
      /** Заказ возвращён (`status: refunded`), деньги возвращены. */
      returnRefunded: string
      /** «Оформить заново» — позиции отменённого заказа обратно в корзину. */
      reorder: string
      /**
       * 409 без срока по заказу с Продамусом: деньги пришли, но заказу не
       * засчитаны, и оплату сверяет магазин (docs/21 §4). Срока нет — без
       * «через минуту»; рядом контакты магазина.
       */
      errReview: string
      errConflict: string
      /**
       * 409 без срока, когда этим способом оплату уже начинали: оплата в пути
       * (3-D Secure, ссылка Продамуса) — не «обновите страницу», а «не платите повторно».
       */
      errProgress: string
      errPay: string
      /** Выбранным способом ссылку не выдали (422) — а другой способ есть. */
      errMethod: string
      /**
       * По заказу жива ссылка Продамуса: другой способ — только через `{min}`
       * минут. Другой способ сейчас не предлагаем: вторая оплата стала бы двойной.
       */
      errBusy: string
    }
  }
  search: {
    loading: string
    all: string
    suggestions: string
    emptyHint: string
  }
  badges: { hit: string; new: string; sale: string }
  region: { title: string; note: string; confirm: string }
  actions: { quickAdd: string; undo: string; removed: string }
  footer: {
    lang: string
    currency: string
    country: string
    care: string
    delivery: string
    payment: string
    returns: string
    contacts: string
    offer: string
    privacy: string
    rights: string
    social: string
    /** Возврат к началу страницы из нижней полосы футера. */
    toTop: string
    subscribeTitle: string
    subscribeNote: string
    subscribeCta: string
    subscribeOk: string
    /** Сервис рассылки не подключён — говорим это прямо, а не молчим. */
    subscribeOff: string
    /** Адрес не похож на адрес. Своя строка вместо системной подсказки браузера. */
    subscribeBad: string
  }
  /**
   * Личный кабинет. Пока это только раскладка: сервера за ней нет, и
   * `note` говорит об этом прямо — так же, как `subscribeOff` про рассылку.
   */
  account: {
    title: string
    note: string
    signIn: string
    signUp: string
    signOut: string
    sections: { profile: string; orders: string; addresses: string; returns: string }
    profile: {
      lead: string
      name: string
      surname: string
      email: string
      phone: string
      birthday: string
      birthdayHint: string
      save: string
      security: string
      password: string
      passwordChange: string
    }
    orders: {
      lead: string
      number: string
      date: string
      status: string
      sum: string
      track: string
      items: string
      repeat: string
      empty: string
      emptyCta: string
    }
    addresses: {
      lead: string
      add: string
      main: string
      makeMain: string
      recipient: string
      country: string
      city: string
      street: string
      zip: string
      phone: string
      save: string
      cancel: string
      edit: string
      remove: string
      empty: string
    }
    returns: {
      lead: string
      order: string
      item: string
      reason: string
      reasons: string[]
      comment: string
      photos: string
      photosHint: string
      photosPick: string
      photosRemove: string
      send: string
      sent: string
    }
    auth: {
      lead: string
      email: string
      password: string
      passwordRepeat: string
      forgot: string
      noAccount: string
      hasAccount: string
    }
  }
  /** Полоса условий над футером: только то, что известно наверняка. */
  promise: { shipping: string; worldwide: string; cost: string }
}

const ru: Dict = {
  meta: {
    title: 'GLASS — ресницы и материалы для наращивания',
    description:
      'GLASS OWM — пучковые ресницы, клей, инструменты и уход. СДЭК по России, Беларуси, Казахстану, Армении и Кыргызстану; в другие страны — через менеджера.',
  },
  nav: {
    shop: 'Каталог',
    lashes: 'Ресницы',
    care: 'Уход',
    tools: 'Инструменты',
    about: 'О бренде',
    skip: 'К содержимому',
    search: 'Поиск',
    searchHint: 'Название, длина, изгиб',
    cart: 'Корзина',
    favorites: 'Избранное',
    menu: 'Меню',
    close: 'Закрыть',
    account: 'Кабинет',
  },
  home: {
    marquee: 'Заметно · Точно · Каждый раз',
    announce: 'Новая коллекция уже в продаже',
    heroLine: 'Взгляд,\nкоторый влюбляет',
    heroNote: 'Безупречный взгляд без визита в салон.',
    heroCta: 'Найти свой образ',
    bestTitle: 'За ними возвращаются',
    newTitle: 'Новое',
    categoriesTitle: 'Категории',
    editorialTitle: 'Точность, которую видно вблизи',
    editorialBody:
      'Пучки отсортированы по длине и изгибу. Рука не ищет.',
    editorialCta: 'О бренде',
    all: 'Весь каталог',
  },
  blocks: {
    featureKicker: 'Начните отсюда',
    featureCta: 'Открыть карточку',
    looksTitle: 'Найдите свой образ',
    looks: [
      { name: 'NATURAL', effect: 'Мягкий, незаметный', spec: '8–11 мм · изгиб C · 10D' },
      { name: 'WISPY', effect: 'Воздушный, с просветом', spec: 'микс 8–14 мм · изгиб C' },
      { name: 'CAT EYE', effect: 'Удлинённый к виску', spec: '14 мм · изгиб C и L' },
      { name: 'VOLUME', effect: 'Плотный, заметный', spec: '20D · лента и микс' },
    ],
    realTitle: 'Как это выглядит',
    realNote: 'Четыре кадра съёмки бренда: коробка, пучки, нанесение, готовый образ.',
    realSteps: ['Упаковка', 'Пучки', 'Лицо', 'Образ'],
    whyTitle: 'Почему эти ресницы',
    why: [
      { title: 'FLAT BASE', body: 'Плоское основание ложится вдоль линии роста.' },
      { title: 'CARBON BLACK', body: 'Угольно-чёрный без постороннего оттенка.' },
      { title: '10D / 20D', body: 'Два объёма: база и плотность.' },
      { title: 'REUSABLE', body: 'Линия FLAMBOYANCE рассчитана на повторное ношение.' },
    ],
    baTitle: 'До и после',
    baNote: 'Пара кадров одного глаза. Съёмку ждём от клиента.',
    baBefore: 'До',
    baAfter: 'После',
    collectionsTitle: 'Коллекции',
    collectionsNote: 'Шесть коллекций. Каждая — своя коробка.',
    reviewsTitle: 'Отзывы',
    reviewsNote:
      'Отзывы не выдуманы и не подставлены: сюда встанут настоящие — с фото и именем.',
    stepsTitle: 'Как наносить',
    steps: [
      { title: 'Подбери размер', body: 'Короткие — во внутренний угол, длинные — во внешний.' },
      { title: 'Нанеси', body: 'Каплю клея на основание, пучок — под свою ресницу.' },
      { title: 'Зафиксируй', body: 'Прижми пинцетом и дай схватиться.' },
    ],
    trustTitle: 'Качество',
    trustNote: 'То, что подтверждено. Остальное ждёт данных от бренда.',
    trust: [
      { title: 'Цвет', body: 'Угольно-чёрный' },
      { title: 'Основание', body: 'Плоское' },
      { title: 'Материал', body: 'Синтетический шёлк' },
      { title: 'Производство', body: 'Китай' },
      { title: 'Комплектация', body: 'Ресницы. Клей отдельно' },
      { title: 'Сертификаты', body: BLANKS.data },
    ],
    finalTitle: 'Твой взгляд.\nТвой образ.',
    finalCta: 'Выбрать ресницы',
    finderTitle: 'Или подберите точнее',
    finderExact: 'Подбор по длине и изгибу',
    kitCta: 'Собрать набор',
    kitDone: 'Набор в корзине',
  },
  info: {
    about: {
      title: 'О бренде',
      lead: 'Профессиональный бренд пучковых ресниц. Создан визажистом Светланой Лелари в 2021 году.',
      claim: 'Открой миру свой взгляд.',
      body: [
        'GLASS EYELASHES — абсолютно новый подход к производству пучковых ресниц для визажистов и любителей макияжа. Роскошный объём, угольно-чёрный цвет и идеальный изгиб — это про нас.',
        'Мы собираем воедино все преимущества мгновенного наращивания и делаем его простым и доступным каждому. Каждый пучок идеально отклеивается от ленты, не теряя своего объёма.',
        'Линейки BASIC и CLASSIC различаются объёмом: 10D и 20D. Длины — 8, 11 и 14 мм, изгиб C. Отдельно идут палетки-миксы и многоразовая лента FLAMBOYANCE.',
      ],
    },
    contacts: {
      title: 'Контакты',
      lead: 'Пишите по любому вопросу — ответим в рабочее время.',
      phone: 'Телефон',
      address: 'Адрес',
    },
    delivery: {
      title: 'Доставка и оплата',
      lead: 'По России, Беларуси, Казахстану, Армении и Кыргызстану — СДЭК. В другие страны заказ оформляет менеджер: напишите нам.',
      body: [
        'СДЭК везёт заказ курьером до двери или до пункта выдачи. Стоимость считается на оформлении — по городу, выбранному из списка.',
        'В остальные страны — Узбекистан, Азербайджан, Таджикистан, Турцию, Испанию, ОАЭ и другие — заказ оформляет менеджер: он посчитает доставку и расскажет, как оплатить.',
        'Оплата на сайте — картой российского банка или по СБП; в другие страны — через менеджера.{free}',
      ],
      free: 'Доставка бесплатная при сумме товаров от {sum}.',
      methodsTitle: 'Чем и куда',
      methodsCols: { name: 'Перевозчик', zone: 'Куда', time: 'Срок', cost: 'Стоимость' },
      methods: [
        {
          name: 'СДЭК — курьером',
          zone: 'Россия, Беларусь, Казахстан, Армения, Кыргызстан',
          time: BLANKS.term,
          cost: 'На оформлении, по адресу',
        },
        {
          name: 'СДЭК — до пункта выдачи',
          zone: 'Россия, Беларусь, Казахстан, Армения, Кыргызстан',
          time: BLANKS.term,
          cost: 'На оформлении, ниже курьерской',
        },
        {
          name: 'Через менеджера',
          zone: 'Другие страны',
          time: 'Сообщит менеджер',
          cost: 'Посчитает менеджер — напишите нам',
        },
      ],
    },
    returns: {
      title: 'Возврат',
      lead: 'Условия возврата задаёт бренд.',
      body: [
        'Ресницы, клей и праймер относятся к товарам личной гигиены: вскрытую упаковку вернуть нельзя.',
        `Порядок возврата нераспечатанного товара и сроки: ${BLANKS.data}`,
      ],
    },
    privacy: {
      title: 'Конфиденциальность',
      lead: 'Что сайт хранит и зачем.',
      body: [
        'Корзина, избранное, валюта и страна хранятся только в браузере покупателя и на сервер не уходят.',
        `Оператор персональных данных — {legal}, {legalAddress}. Персональные данные (имя, телефон, адрес электронной почты, адрес доставки) обрабатываются для оформления и доставки заказа, ответа на обращение и информирования о статусе заказа — на основании согласия покупателя. Данные не передаются третьим лицам, кроме служб доставки в объёме, необходимом для вручения заказа. Согласие отзывается в любой момент письмом на {email}; после отзыва данные удаляются, если нет иных законных оснований для их хранения.`,
      ],
    },
  },
  notFound: {
    title: 'Страницы нет',
    note: 'Ссылка устарела или в адресе опечатка.',
    cta: 'В каталог',
    home: 'На главную',
  },
  catalog: {
    title: 'Каталог',
    filters: 'Фильтры',
    sort: 'Сортировка',
    sortPopular: 'Популярные',
    sortPriceUp: 'Сначала дешевле',
    sortPriceDown: 'Сначала дороже',
    sortNew: 'Новинки',
    reset: 'Сбросить',
    apply: 'Показать',
    found: 'Найдено',
    toList: 'К началу списка',
    empty: 'Ничего не нашлось',
    emptyHint: 'Снимите часть фильтров или измените запрос.',
    inStock: 'В наличии',
    outOfStock: 'Нет в наличии',
    availability: 'Наличие',
    price: 'Цена',
    category: 'Категория',
    length: 'Длина',
    curl: 'Изгиб',
    volume: 'Объём',
    from: 'От',
    to: 'До',
        breadcrumbs: 'Хлебные крошки',
    lead: 'Ресницы, уход и инструменты бренда.',
    items: { one: 'позиция', few: 'позиции', many: 'позиций', other: 'позиции' },
    active: 'Выбрано',
    removeFilter: 'Убрать фильтр',
    sections: 'Разделы каталога',
    offline: 'Каталог сейчас недоступен',
    offlineHint: 'Товары не загрузились. Обновите страницу через минуту — или напишите нам, если это повторится.',
  },
  product: {
    add: 'В корзину',
    added: 'В корзине',
    unavailable: 'Нет в наличии',
    description: 'Описание',
    specs: 'Характеристики',
    delivery: 'Доставка',
    care: 'Уход',
    related: 'С этим берут',
    gallery: 'Галерея',
    zoom: 'Открыть во весь экран',
    prev: 'Предыдущий кадр',
    next: 'Следующий кадр',
    photoBlank: '— ФОТО —',
    variant: 'Вариант',
    sku: 'Артикул',
    rubPrice: 'Оплата в рублях: {sum}',
    recent: 'Недавно смотрели',
    about: 'О товаре',
    usage: 'Применение',
    usageBody: [
      'Наносите клей равномерно и по всей длине накладных ресниц. Используйте пинцет, чтобы аккуратно приложить ресницы к своим, начиная от центра и плавно двигаясь к концам: это поможет избежать неравномерного распределения.',
      'Снимать накладные ресницы нужно осторожно, чтобы не повредить свои собственные. Используйте средство для снятия макияжа или косметическое масло, чтобы размягчить клей.',
      'Не тяните за ресницы — это может привести к повреждениям.',
    ],
    noGlue: 'Клей не входит в комплект.',
    specMaterial: 'Материал',
    specMaterialValue: 'Синтетический шёлк',
    specSkin: 'Тип кожи',
    specSkinValue: 'Для всех типов кожи',
    specCountry: 'Страна производства',
    specCountryValue: 'Китай',
    specMaker: 'Изготовитель',
  },
  favorites: {
    title: 'Избранное',
    lead: 'Отмеченное сердцем остаётся здесь — на этом устройстве, без регистрации.',
    empty: 'Пока пусто',
    emptyHint: 'Сердце на карточке товара откладывает его сюда.',
  },
  cart: {
    title: 'Корзина',
    empty: 'Корзина пуста',
    toShop: 'В каталог',
    item: 'Товар',
    qty: 'Количество',
    remove: 'Убрать',
    promo: 'Промокод',
    promoApply: 'Применить',
    promoOk: 'Промокод применён',
    promoLater: 'Промокод принят — скидка появится, когда выберете доставку.',
    subtotal: 'Товары',
    shipping: 'Доставка',
    shippingFree: 'Бесплатно',
    shippingLater: 'Рассчитаем при оформлении',
    total: 'Итого',
    totalNoShipping: 'Итого без доставки',
    checkout: 'Оформить заказ',
    country: 'Страна',
    shippingManual: 'Через менеджера',
    pricePending: 'Прайс витрины ещё не проставлен — итог здесь не считается. Цену и доставку посчитает магазин при оформлении.',
  },
  checkout: {
    title: 'Оформление заказа',
    lead: 'Цены, скидку и доставку подтверждает магазин — в итоге стоит то, что он вернул.',
    back: 'Вернуться в корзину',
    contacts: 'Кому доставить',
    name: 'Имя и фамилия',
    email: 'Email',
    emailHint: 'По нему магазин найдёт заказ и пришлёт подтверждение.',
    phone: 'Телефон',
    phoneHint: 'Нужен курьеру и пункту выдачи.',
    delivery: 'Куда доставить',
    courier: 'Курьером до адреса',
    pvz: 'До пункта выдачи СДЭК',
    city: 'Город',
    cityHint: 'Начните вводить название и выберите из списка.',
    cityEmpty: 'Такого города у СДЭК нет',
    cityLatin: 'Введите название города по-русски, например «{city}»',
    cityFailed: 'Список городов не загрузился',
    address: 'Улица, дом, квартира',
    pvzTitle: 'Пункт выдачи',
    pvzNoCity: 'Сначала выберите город из списка',
    pvzChoose: 'Выберите пункт выдачи',
    pvzEmpty: 'В этом городе пунктов выдачи СДЭК нет',
    pvzFailed: 'Пункты выдачи не загрузились',
    toCourier: 'Доставить курьером до адреса',
    pvzLoading: 'Загружаем пункты выдачи…',
    pvzSearch: 'Найти пункт выдачи',
    pvzSearchHint: 'Улица, метро, индекс',
    pvzFound: 'Найдено: {n}',
    pvzNone: 'По этому запросу пунктов нет',
    pvzShown: 'Показаны {shown} из {total}',
    pvzMore: 'Показать ещё {n}',
    pvzKind: { pvz: 'Пункт выдачи', postamat: 'Постамат' },
    pvzMetro: 'м.',
    comment: 'Комментарий к заказу',
    commentHint: 'Необязательно. Что важно знать сборщику или курьеру.',
    payment: 'Оплата',
    paymentCod: 'При получении — курьеру или в пункте выдачи',
    paymentOnline: 'Банковской картой онлайн',
    paymentOnlineNote:
      'После подтверждения откроется защищённая платёжная страница. Списание в рублях; платёжные данные остаются у платёжного сервиса и вашего банка — магазин их не получает.',
    paymentNote: 'Списание в рублях. Платёжные данные остаются у платёжного сервиса и вашего банка — магазин их не получает.',
    paymentNone: 'Онлайн-оплата сейчас недоступна',
    paymentNoneNote: 'Заказ можно оформить: он сохранится, и магазин свяжется с вами, чтобы договориться об оплате.',
    providers: {
      tbank: { title: 'Банковской картой', note: 'Оплата на защищённой странице Т-Банка' },
      prodamus: {
        title: 'Картой или по СБП',
        note: 'Оплата через сервис Prodamus: карта российского банка или СБП',
      },
    },
    providerOther: { title: 'Онлайн-оплата', note: 'Оплата на защищённой платёжной странице' },
    submitPay: 'Перейти к оплате',
    summary: 'Ваш заказ',
    gift: 'Подарок',
    recalc: 'Считаем…',
    deliveryWait: 'Рассчитаем после выбора города из списка',
    deliveryUnknown: 'Доставку по этому адресу рассчитать не удалось. Выберите другой способ или напишите нам.',
    calcDelivery: 'Считаем доставку…',
    currencyNote:
      'Банк спишет рубли. Сумма в {cur} — справочная: рубли в вашу валюту пересчитает ваш банк, по своему курсу.',
    managerNote: 'Стоимость и способ оплаты согласует менеджер.',
    approx: '{sum} по курсу магазина',
    toPay: 'К оплате',
    submit: 'Подтвердить заказ',
    sending: 'Отправляем…',
    agree: 'Подтверждая заказ, вы соглашаетесь с условиями доставки и возврата и на обработку персональных данных.',
    badName: 'Напишите имя — хотя бы два символа',
    badEmail: 'Проверьте адрес: в нём должны быть собака и точка',
    badPhone: 'Номер короче десяти цифр — проверьте код',
    badCity: 'Выберите город из списка',
    badAddress: 'Укажите улицу и дом',
    badPvz: 'Выберите пункт выдачи',
    errStock: 'Пока вы оформляли, часть позиций разобрали. Вернитесь в корзину и уменьшите количество.',
    errInvalid: 'Магазин не принял заказ. Проверьте контакты и адрес или напишите нам — поможем оформить.',
    errUnavailable: 'Этих позиций больше нет в продаже',
    errNetwork: 'Магазин не ответил. Попробуйте ещё раз — повторная отправка не создаст второй заказ.',
    errQuote: 'Магазин не ответил — суммы не посчитаны.',
    errCountry: 'Доставку в эту страну пока оформляем через менеджера — напишите нам.',
    errNothingToPay: 'Сумма заказа — 0, онлайн платить нечего. Напишите нам — оформим заказ вручную.',
    errPaymentsOff: 'Онлайн-оплата сейчас недоступна. Напишите нам — оформим заказ вручную.',
    errPromo: 'Промокод не подходит к этому заказу. Уберите его или проверьте условия акции.',
    errOff: 'Оформление заказа пока не подключено. Напишите нам — соберём заказ вручную.',
    errStockItems: 'Нет в наличии: {items}. Уберите позицию или уменьшите количество в корзине.',
    promoReasons: {
      not_found: 'Такого промокода нет.',
      inactive: 'Такого промокода нет или он сейчас не действует.',
      not_started: 'Акция по этому промокоду ещё не началась.',
      expired: 'Срок действия промокода закончился.',
      below_min_total: 'Сумма заказа меньше минимальной для этого промокода.',
      below_min_qty: 'В заказе меньше товаров, чем нужно для этого промокода.',
      usage_limit_reached: 'Лимит промокода исчерпан.',
      per_customer_limit_reached: 'Вы уже воспользовались этим промокодом.',
      invalid_kind: 'Этот промокод не подходит к заказу.',
    },
    promoDrop: 'Уберите его — заказ оформится без скидки.',
    promoNoGain: 'Промокод действует, но к этому заказу скидки не даёт.',
    promoPending: 'Промокод в поле изменён — нажмите «Применить».',
    recent: {
      title: 'Ваш заказ {number} оформлен',
      note: 'Если оплата не прошла, оплатить его можно на странице заказа — там же его статус.',
      open: 'Перейти к заказу',
      more: 'Ещё заказы за сутки:',
    },
    manual: {
      title: 'Доставку в {country} пока оформляем через менеджера',
      note: 'Напишите или позвоните — менеджер посчитает доставку и расскажет, как оплатить заказ.',
      write: 'Написать менеджеру',
      writeNote: 'Откроется письмо, в котором уже есть состав корзины.',
      subject: 'Заказ GLASS: {country}',
      intro: 'Здравствуйте! Хочу заказать с доставкой в {country}:',
      ask: 'Имя, телефон, город и адрес доставки:',
    },
    done: {
      title: 'Заказ принят',
      cancelledTitle: 'Заказ отменён',
      number: 'Номер заказа',
      sum: 'Сумма заказа',
      lead: 'Мы свяжемся с вами, чтобы подтвердить состав и срок доставки.',
      note: 'Ссылка на заказ сохранена в этом браузере: с этого устройства статус откроется без номера и ключа.',
      track: 'Статус заказа',
      toShop: 'Вернуться в каталог',
    },
    status: {
      title: 'Заказ',
      state: 'Статус заказа',
      payment: 'Оплата',
      shipping: 'Доставка',
      track: 'Трек-номер',
      city: 'Город',
      items: 'Состав заказа',
      sum: 'Итого',
      placed: 'Оформлен',
      loading: 'Загружаем заказ…',
      notFound: 'Заказ не найден. Проверьте номер или откройте ссылку из письма — в ней есть ключ доступа.',
      noToken: 'Этот заказ оформлен в другом браузере. Откройте ссылку из письма о заказе.',
      retry: 'Попробовать ещё раз',
      refundDue: 'Ожидает возврата',
      refunded: 'Возвращено',
      codes: {
        order: {
          new: 'Новый',
          awaiting_payment: 'Ожидает оплаты',
          paid: 'Оплачен',
          packed: 'Собран',
          shipped: 'Отгружен',
          delivered: 'Доставлен',
          completed: 'Завершён',
          cancelled: 'Отменён',
          refunded: 'Возврат',
        },
        payment: {
          pending: 'Ожидает',
          authorized: 'Авторизована',
          paid: 'Оплачена',
          failed: 'Ошибка',
          refunded: 'Возврат',
        },
        delivery: {
          pending: 'Ожидает',
          registered: 'Зарегистрирована',
          in_transit: 'В пути',
          delivered: 'Доставлена',
          returned: 'Возврат',
          cancelled: 'Отменена',
        },
      },
    },
    pay: {
      pay: 'Оплатить заказ',
      paying: 'Открываем оплату…',
      paid: 'Заказ оплачен. Спасибо!',
      pending: 'Ждём подтверждения оплаты от банка…',
      pendingLong:
        'Банк ещё не прислал подтверждение. Если деньги списались, статус обновится сам — загляните сюда через пару минут.',
      failed: 'Оплата не прошла. Заказ сохранён — попробуйте ещё раз.',
      unpaid: 'Заказ ждёт оплаты.',
      returned: 'Заказ ждёт оплаты. Если вы уже оплатили — статус обновится сам.',
      notOpened: 'Не удалось открыть оплату. Заказ сохранён — попробуйте ещё раз.',
      stale:
        'Заказ ждёт оплаты: подтверждения от банка пока нет. Если деньги уже списались — проверьте статус ещё раз или напишите нам, заказ сохранён.',
      check: 'Проверить статус',
      unavailable: 'Онлайн-оплата сейчас недоступна, заказ сохранён — магазин свяжется с вами.',
      method: 'Способ оплаты',
      cancelled: 'Заказ отменён: оплата не поступила.',
      cancelledNote: 'Резерв товаров снят. Позиции можно вернуть в корзину и оформить заказ заново.',
      cancelledRefund:
        'Заказ отменён. Деньги вернём на карту — обычно в течение нескольких дней; если не пришли — свяжитесь с магазином.',
      cancelledRefunded: 'Заказ отменён, деньги возвращены.',
      cancelledPlain: 'Заказ отменён.',
      returnRefund:
        'Заказ возвращён. Деньги вернём на карту — обычно в течение нескольких дней; если не пришли — свяжитесь с магазином.',
      returnRefunded: 'Заказ возвращён, деньги возвращены.',
      reorder: 'Оформить заново',
      errReview:
        'Оплата по заказу проверяется — не платите повторно. Если вопрос не решится в течение дня, свяжитесь с магазином.',
      errConflict: 'Заказ уже оплачен или оплата идёт прямо сейчас. Обновите страницу через минуту.',
      errProgress:
        'Оплата по этому заказу уже идёт — не платите повторно. Статус на этой странице обновится, как только банк её подтвердит.',
      errPay: 'Не удалось открыть оплату. Попробуйте ещё раз или напишите нам — заказ сохранён.',
      errMethod: 'Этим способом оплату открыть не удалось. Выберите другой или напишите нам — заказ сохранён.',
      errBusy:
        'Оплата по прежней ссылке ещё может пройти. Сменить способ можно будет примерно через {min} мин. Если вы уже оплатили — не платите повторно: статус обновится сам.',
    },
  },
  search: {
    loading: 'Ищем…',
    all: 'Показать все результаты',
    emptyHint: 'Проверьте написание или попробуйте другое слово.',
    suggestions: 'Подсказки',
  },
  badges: { hit: 'Хит', new: 'New', sale: 'Скидка' },
  region: {
    title: 'Регион доставки',
    note: 'От него зависят валюта и способ доставки.',
    confirm: 'Подтвердить',
  },
  actions: { quickAdd: 'В корзину', undo: 'Вернуть', removed: 'Убрали из корзины' },
  footer: {
    lang: 'Язык',
    currency: 'Валюта',
    country: 'Страна',
    care: 'Помощь',
    delivery: 'Доставка и оплата',
    payment: 'Оплата',
    returns: 'Возврат',
    contacts: 'Контакты',
    offer: 'Оферта',
    privacy: 'Конфиденциальность',
    rights: 'Все права защищены',
    social: 'Соцсети',
    toTop: 'Наверх',
    subscribeTitle: 'Письма о новом',
    subscribeNote: 'Новые линейки и поступления. Не чаще раза в месяц.',
    subscribeCta: 'Подписаться',
    subscribeOk: 'Готово. Проверьте почту.',
    subscribeOff: 'Рассылка ещё не подключена.',
    subscribeBad: 'Проверьте адрес: похоже, в нём опечатка.',
  },
  account: {
    title: 'Кабинет',
    note: 'Кабинет ещё не подключён к серверу: раскладка готова, но ничего не сохраняется и никуда не отправляется.',
    signIn: 'Войти',
    signUp: 'Регистрация',
    signOut: 'Выйти',
    sections: { profile: 'Профиль', orders: 'Заказы', addresses: 'Адреса', returns: 'Возврат' },
    profile: {
      lead: 'Имя и телефон нужны курьеру, почта — чтобы прислать номер отправления.',
      name: 'Имя',
      surname: 'Фамилия',
      email: 'Email',
      phone: 'Телефон',
      birthday: 'Дата рождения',
      birthdayHint: 'Необязательно. Нужна только для поздравления.',
      save: 'Сохранить',
      security: 'Безопасность',
      password: 'Пароль',
      passwordChange: 'Сменить пароль',
    },
    orders: {
      lead: 'Заказы не выдуманы и не подставлены: сюда встанут настоящие — с номером, статусом и трек-номером.',
      number: 'Заказ',
      date: 'Дата',
      status: 'Статус',
      sum: 'Сумма',
      track: 'Трек-номер',
      items: 'Состав',
      repeat: 'Повторить заказ',
      empty: 'Заказов пока нет',
      emptyCta: 'В каталог',
    },
    addresses: {
      lead: 'Сохранённый адрес не приходится вводить заново при каждом заказе.',
      add: 'Добавить адрес',
      main: 'Основной',
      makeMain: 'Сделать основным',
      recipient: 'Получатель',
      country: 'Страна',
      city: 'Город',
      street: 'Улица, дом, квартира',
      zip: 'Индекс',
      phone: 'Телефон',
      save: 'Сохранить',
      cancel: 'Отмена',
      edit: 'Изменить',
      remove: 'Удалить',
      empty: 'Адресов пока нет',
    },
    returns: {
      lead: 'Ресницы, клей и праймер — товары личной гигиены: вскрытую упаковку вернуть нельзя.',
      order: 'Номер заказа',
      item: 'Товар',
      reason: 'Причина',
      reasons: ['Не подошла длина', 'Не подошёл изгиб', 'Повреждена упаковка', 'Пришло не то', 'Другое'],
      comment: 'Что случилось',
      photos: 'Фотографии',
      photosHint: 'Перетащите файлы сюда или выберите на устройстве. До пяти кадров.',
      photosPick: 'Выбрать файлы',
      photosRemove: 'Убрать кадр',
      send: 'Отправить заявку',
      sent: 'Заявка не ушла: приём возвратов ещё не подключён.',
    },
    auth: {
      lead: 'Заказы, адреса и возвраты хранятся в кабинете.',
      email: 'Email',
      password: 'Пароль',
      passwordRepeat: 'Пароль ещё раз',
      forgot: 'Забыли пароль?',
      noAccount: 'Нет аккаунта? Зарегистрируйтесь',
      hasAccount: 'Уже есть аккаунт? Войдите',
    },
  },
  promise: {
    shipping: 'СДЭК: Россия, Беларусь, Казахстан, Армения, Кыргызстан',
    worldwide: 'В другие страны — через менеджера',
    cost: 'Стоимость — на оформлении',
  },
}

const en: Dict = {
  meta: {
    title: 'GLASS — lash clusters and supplies',
    description:
      'GLASS OWM — cluster lashes, adhesive, tools and aftercare. CDEK to Russia, Belarus, Kazakhstan, Armenia and Kyrgyzstan; other countries through our manager.',
  },
  nav: {
    shop: 'Shop',
    lashes: 'Lashes',
    care: 'Care',
    tools: 'Tools',
    about: 'About',
    skip: 'Skip to content',
    search: 'Search',
    searchHint: 'Name, length, curl',
    cart: 'Cart',
    favorites: 'Saved',
    menu: 'Menu',
    close: 'Close',
    account: 'Account',
  },
  home: {
    marquee: 'Noticed · Exact · Every time',
    announce: 'The new collection is in',
    heroLine: 'A look\nyou fall for',
    heroNote: 'A flawless look without the salon.',
    heroCta: 'Find your look',
    bestTitle: 'The ones people come back for',
    newTitle: 'New in',
    categoriesTitle: 'Categories',
    editorialTitle: 'Precision you see up close',
    editorialBody:
      'Clusters are sorted by length and curl. Your hand never searches.',
    editorialCta: 'About the brand',
    all: 'Everything',
  },
  blocks: {
    featureKicker: 'Start here',
    featureCta: 'Open the product',
    looksTitle: 'Find your signature look',
    looks: [
      { name: 'NATURAL', effect: 'Soft, barely there', spec: '8–11 mm · C curl · 10D' },
      { name: 'WISPY', effect: 'Airy, with gaps', spec: '8–14 mm mix · C curl' },
      { name: 'CAT EYE', effect: 'Longer to the temple', spec: '14 mm · C and L curl' },
      { name: 'VOLUME', effect: 'Dense, unmistakable', spec: '20D · strip and mix' },
    ],
    realTitle: 'How it looks',
    realNote: 'Four frames of the brand’s own footage: the box, the clusters, the application, the finished look.',
    realSteps: ['Box', 'Clusters', 'Face', 'Look'],
    whyTitle: 'Why these lashes',
    why: [
      { title: 'FLAT BASE', body: 'A flat base sits along the lash line.' },
      { title: 'CARBON BLACK', body: 'Carbon black with no other cast.' },
      { title: '10D / 20D', body: 'Two volumes: a base and a fill.' },
      { title: 'REUSABLE', body: 'The FLAMBOYANCE line is made to be worn again.' },
    ],
    baTitle: 'Before and after',
    baNote: 'Two frames of one eye. Awaiting the brand shoot.',
    baBefore: 'Before',
    baAfter: 'After',
    collectionsTitle: 'Collections',
    collectionsNote: 'Six collections. Each in its own box.',
    reviewsTitle: 'Reviews',
    reviewsNote: 'Nothing here is invented: real reviews go in, with a photo and a name.',
    stepsTitle: 'How to apply',
    steps: [
      { title: 'Pick the size', body: 'Short in the inner corner, long in the outer.' },
      { title: 'Apply', body: 'A drop on the base, the cluster under your own lash.' },
      { title: 'Set', body: 'Press with tweezers and let it take.' },
    ],
    trustTitle: 'Quality',
    trustNote: 'What is confirmed. The rest is waiting on the brand.',
    trust: [
      { title: 'Colour', body: 'Carbon black' },
      { title: 'Base', body: 'Flat' },
      { title: 'Material', body: 'Synthetic silk' },
      { title: 'Made in', body: 'China' },
      { title: 'In the box', body: 'Lashes. Glue sold separately' },
      { title: 'Certificates', body: BLANKS.data },
    ],
    finalTitle: 'Your eyes.\nYour look.',
    finalCta: 'Choose your lashes',
    finderTitle: 'Or pick it exactly',
    finderExact: 'Pick by length and curl',
    kitCta: 'Build the kit',
    kitDone: 'Kit is in the cart',
  },
  info: {
    about: {
      title: 'About',
      lead: 'A professional cluster-lash brand. Founded in 2021 by the makeup artist Svetlana Lelari.',
      claim: 'Open your eyes to the world.',
      body: [
        'GLASS EYELASHES is a genuinely new approach to making cluster lashes, for makeup artists and for anyone who does their own. Rich volume, coal-black colour and an exact curl — that is us.',
        'We take everything that makes extensions worth having and make it simple and available to everyone. Every cluster lifts off the strip cleanly, without losing its volume.',
        'BASIC and CLASSIC differ by volume: 10D and 20D. Lengths are 8, 11 and 14 mm, C curl. Mixed trays and the reusable FLAMBOYANCE strip sit alongside them.',
      ],
    },
    contacts: {
      title: 'Contact',
      lead: 'Write to us about anything — we answer during working hours.',
      phone: 'Phone',
      address: 'Address',
    },
    delivery: {
      title: 'Shipping & payment',
      lead: 'CDEK to Russia, Belarus, Kazakhstan, Armenia and Kyrgyzstan. For other countries our manager arranges the order — write to us.',
      body: [
        'CDEK delivers by courier to your door or to a pickup point. The cost is calculated at checkout, from the city picked in the list.',
        'For other countries — Uzbekistan, Azerbaijan, Tajikistan, Türkiye, Spain, the UAE and the rest — our manager arranges the order: they will work out the shipping and explain how to pay.',
        'Payment on the website — by a Russian bank card or via SBP; for other countries — through our manager.{free}',
      ],
      free: 'Shipping is free when the items total {sum} or more.',
      methodsTitle: 'What goes where',
      methodsCols: { name: 'Carrier', zone: 'Where', time: 'Time', cost: 'Cost' },
      methods: [
        {
          name: 'CDEK — courier',
          zone: 'Russia, Belarus, Kazakhstan, Armenia, Kyrgyzstan',
          time: BLANKS.term,
          cost: 'At checkout, from the address',
        },
        {
          name: 'CDEK — pickup point',
          zone: 'Russia, Belarus, Kazakhstan, Armenia, Kyrgyzstan',
          time: BLANKS.term,
          cost: 'At checkout, below courier',
        },
        {
          name: 'Through our manager',
          zone: 'Other countries',
          time: 'Set by the manager',
          cost: 'Worked out by the manager — write to us',
        },
      ],
    },
    returns: {
      title: 'Returns',
      lead: 'Return terms are set by the brand.',
      body: [
        'Lashes, adhesive and primer are personal-care goods: an opened package cannot be returned.',
        `The procedure for unopened goods and the time limits: ${BLANKS.data}`,
      ],
    },
    privacy: {
      title: 'Privacy',
      lead: 'What the site stores and why.',
      body: [
        'Cart, saved items, currency and country stay in the browser and never reach a server.',
        `The data controller is {legal}, {legalAddress}. Personal data (name, phone, email and delivery address) is processed to place and deliver an order, to answer enquiries and to inform about order status — on the basis of the buyer’s consent. The data is not passed to third parties, apart from delivery services to the extent needed to hand over the order. Consent may be withdrawn at any time by writing to {email}; after withdrawal the data is deleted unless there is another lawful ground to keep it.`,
      ],
    },
  },
  notFound: {
    title: 'Page not found',
    note: 'The link is outdated or the address has a typo.',
    cta: 'Go to shop',
    home: 'Home',
  },
  catalog: {
    title: 'Shop',
    filters: 'Filters',
    sort: 'Sort',
    sortPopular: 'Most popular',
    sortPriceUp: 'Price, low to high',
    sortPriceDown: 'Price, high to low',
    sortNew: 'Newest',
    reset: 'Clear',
    apply: 'Show',
    found: 'Found',
    toList: 'Back to the top of the list',
    empty: 'Nothing found',
    emptyHint: 'Clear a filter or change the search.',
    inStock: 'In stock',
    outOfStock: 'Sold out',
    availability: 'Availability',
    price: 'Price',
    category: 'Category',
    length: 'Length',
    curl: 'Curl',
    volume: 'Volume',
    from: 'From',
    to: 'To',
        breadcrumbs: 'Breadcrumbs',
    lead: 'Lashes, aftercare and tools by the brand.',
    items: { one: 'item', other: 'items' },
    active: 'Selected',
    removeFilter: 'Remove filter',
    sections: 'Catalog sections',
    offline: 'The catalogue is unavailable right now',
    offlineHint: 'The products did not load. Please refresh in a minute — or write to us if it happens again.',
  },
  product: {
    add: 'Add to cart',
    added: 'In cart',
    unavailable: 'Sold out',
    description: 'Description',
    specs: 'Details',
    delivery: 'Shipping',
    care: 'Care',
    related: 'Goes with',
    gallery: 'Gallery',
    zoom: 'Open full screen',
    prev: 'Previous image',
    next: 'Next image',
    photoBlank: '— PHOTO —',
    variant: 'Option',
    sku: 'SKU',
    rubPrice: 'Charged in roubles: {sum}',
    recent: 'Recently viewed',
    about: 'About this product',
    usage: 'How to use',
    usageBody: [
      'Apply the glue evenly along the whole length of the lash band. Use tweezers to place the cluster against your own lashes, starting at the centre and moving smoothly towards the ends — that keeps the spacing even.',
      'Remove the lashes gently so you do not damage your own. Soften the glue with makeup remover or a cosmetic oil first.',
      'Never pull the lashes off — that is how damage happens.',
    ],
    noGlue: 'Glue is not included.',
    specMaterial: 'Material',
    specMaterialValue: 'Synthetic silk',
    specSkin: 'Skin type',
    specSkinValue: 'All skin types',
    specCountry: 'Country of manufacture',
    specCountryValue: 'China',
    specMaker: 'Manufacturer',
  },
  favorites: {
    title: 'Saved',
    lead: 'Whatever you mark with a heart stays here — on this device, no sign-up needed.',
    empty: 'Nothing here yet',
    emptyHint: 'The heart on a product card puts it aside for you.',
  },
  cart: {
    title: 'Cart',
    empty: 'Your cart is empty',
    toShop: 'Go to shop',
    item: 'Item',
    qty: 'Qty',
    remove: 'Remove',
    promo: 'Promo code',
    promoApply: 'Apply',
    promoOk: 'Promo code applied',
    promoLater: 'Promo code accepted — the discount will appear once you choose delivery.',
    subtotal: 'Items',
    shipping: 'Shipping',
    shippingFree: 'Free',
    shippingLater: 'Calculated at checkout',
    total: 'Total',
    totalNoShipping: 'Total before shipping',
    checkout: 'Checkout',
    country: 'Country',
    shippingManual: 'Via our manager',
    pricePending: 'Storefront prices are not in yet, so the total is not shown here. The shop calculates price and shipping at checkout.',
  },
  checkout: {
    title: 'Checkout',
    lead: 'Prices, discounts and shipping are confirmed by the shop — the total below is the one it returned.',
    back: 'Back to cart',
    contacts: 'Who receives it',
    name: 'First and last name',
    email: 'Email',
    emailHint: 'The shop finds your order by it and sends the confirmation there.',
    phone: 'Phone',
    phoneHint: 'The courier and the pickup point need it.',
    delivery: 'Where to deliver',
    courier: 'Courier to your address',
    pvz: 'CDEK pickup point',
    city: 'City',
    cityHint: 'Type the name in Russian, e.g. “{city}”, and pick it from the list.',
    cityEmpty: 'CDEK has no such city',
    cityLatin: 'Type the city name in Russian, e.g. “{city}”',
    cityFailed: 'The city list did not load',
    address: 'Street, building, apartment',
    pvzTitle: 'Pickup point',
    pvzNoCity: 'Pick the city from the list first',
    pvzChoose: 'Choose a pickup point',
    pvzEmpty: 'There are no CDEK pickup points in this city',
    pvzFailed: 'The pickup points did not load',
    toCourier: 'Deliver by courier instead',
    pvzLoading: 'Loading pickup points…',
    pvzSearch: 'Find a pickup point',
    pvzSearchHint: 'Street, metro, postcode',
    pvzFound: 'Found: {n}',
    pvzNone: 'No pickup points match',
    pvzShown: 'Showing {shown} of {total}',
    pvzMore: 'Show {n} more',
    pvzKind: { pvz: 'Pickup point', postamat: 'Parcel locker' },
    pvzMetro: 'Metro',
    comment: 'Order comment',
    commentHint: 'Optional. Anything the packer or the courier should know.',
    payment: 'Payment',
    paymentCod: 'On delivery — to the courier or at the pickup point',
    paymentOnline: 'Online by bank card',
    paymentOnlineNote:
      'After you confirm, a secure payment page opens. Charged in roubles; your payment details stay with the payment provider and your bank — the shop never receives them.',
    paymentNote: 'Charged in roubles. Your payment details stay with the payment provider and your bank — the shop never receives them.',
    paymentNone: 'Online payment is not available right now',
    paymentNoneNote: 'You can still place the order: it will be saved, and the shop will contact you to arrange payment.',
    providers: {
      tbank: { title: 'By bank card', note: 'Paid on a secure T-Bank page' },
      prodamus: {
        title: 'Card or SBP',
        note: 'Paid via Prodamus: a card issued by a Russian bank, or SBP (Russia’s Faster Payments System)',
      },
    },
    providerOther: { title: 'Online payment', note: 'Paid on a secure payment page' },
    submitPay: 'Proceed to payment',
    summary: 'Your order',
    gift: 'Gift',
    recalc: 'Calculating…',
    deliveryWait: 'Calculated once you pick the city from the list',
    deliveryUnknown: 'Shipping to this address could not be calculated. Pick another method or write to us.',
    calcDelivery: 'Calculating shipping…',
    currencyNote:
      'Your bank will charge roubles. The {cur} amount is for reference only: your bank converts the roubles into your currency at its own rate.',
    managerNote: 'Our manager will confirm the total and how to pay.',
    approx: '{sum} at the shop’s rate',
    toPay: 'To pay',
    submit: 'Place the order',
    sending: 'Sending…',
    agree: 'By placing the order you accept the delivery and returns terms and the processing of your personal data.',
    badName: 'Please write your name — at least two characters',
    badEmail: 'Check the address: it needs an @ and a dot',
    badPhone: 'Fewer than ten digits — check the country code',
    badCity: 'Pick the city from the list',
    badAddress: 'Add the street and building',
    badPvz: 'Choose the pickup point',
    errStock: 'Some items sold out while you were checking out. Go back to the cart and lower the quantity.',
    errInvalid: 'The shop did not accept the order. Check your contact details and address, or write to us and we will help.',
    errUnavailable: 'These items are no longer on sale',
    errNetwork: 'The shop did not answer. Try again — a second attempt will not create a second order.',
    errQuote: 'The shop did not answer, so the totals are not calculated.',
    errCountry: 'Orders to this country go through our manager for now — please write to us.',
    errNothingToPay: 'The order total is zero, so there is nothing to pay online. Write to us and we will place the order by hand.',
    errPaymentsOff: 'Online payment is not available right now. Write to us and we will place the order by hand.',
    errPromo: 'The promo code does not apply to this order. Remove it or check the terms of the offer.',
    errOff: 'Checkout is not connected yet. Write to us and we will put the order together by hand.',
    errStockItems: 'Out of stock: {items}. Remove the item or lower the quantity in the cart.',
    promoReasons: {
      not_found: 'There is no such promo code.',
      inactive: 'There is no such promo code, or it is not active right now.',
      not_started: 'The offer for this promo code has not started yet.',
      expired: 'The promo code has expired.',
      below_min_total: 'The order total is below the minimum for this promo code.',
      below_min_qty: 'The order has fewer items than this promo code requires.',
      usage_limit_reached: 'The promo code has reached its usage limit.',
      per_customer_limit_reached: 'You have already used this promo code.',
      invalid_kind: 'This promo code does not apply to the order.',
    },
    promoDrop: 'Remove it to place the order without the discount.',
    promoNoGain: 'The promo code is valid but gives no discount on this order.',
    promoPending: 'The promo code in the field has changed — press “Apply”.',
    recent: {
      title: 'Your order {number} is placed',
      note: 'If the payment did not go through, you can pay on the order page — its status is there too.',
      open: 'Go to the order',
      more: 'Other orders from the last day:',
    },
    manual: {
      title: 'Delivery to {country} is arranged through our manager for now',
      note: 'Write or call: the manager will work out the shipping and explain how to pay for the order.',
      write: 'Email the manager',
      writeNote: 'The email opens with your cart already in it.',
      subject: 'GLASS order: {country}',
      intro: 'Hello! I would like to order with delivery to {country}:',
      ask: 'Name, phone, city and delivery address:',
    },
    done: {
      title: 'Order placed',
      cancelledTitle: 'Order cancelled',
      number: 'Order number',
      sum: 'Order total',
      lead: 'We will contact you to confirm the contents and the delivery date.',
      note: 'The link to the order is saved in this browser: from this device the status opens without the number or the key.',
      track: 'Order status',
      toShop: 'Back to the shop',
    },
    status: {
      title: 'Order',
      state: 'Order status',
      payment: 'Payment',
      shipping: 'Delivery',
      track: 'Tracking number',
      city: 'City',
      items: 'Items',
      sum: 'Total',
      placed: 'Placed',
      loading: 'Loading the order…',
      notFound: 'Order not found. Check the number or open the link from the email — it carries the access key.',
      noToken: 'This order was placed in another browser. Open the link from the order email.',
      retry: 'Try again',
      refundDue: 'Awaiting refund',
      refunded: 'Refunded',
      codes: {
        order: {
          new: 'New',
          awaiting_payment: 'Awaiting payment',
          paid: 'Paid',
          packed: 'Packed',
          shipped: 'Shipped',
          delivered: 'Delivered',
          completed: 'Completed',
          cancelled: 'Cancelled',
          refunded: 'Returned',
        },
        payment: {
          pending: 'Awaiting payment',
          authorized: 'Authorised by the bank',
          paid: 'Paid',
          failed: 'Failed',
          refunded: 'Refunded',
        },
        delivery: {
          pending: 'Awaiting dispatch',
          registered: 'Booked with the courier',
          in_transit: 'In transit',
          delivered: 'Delivered',
          returned: 'Returned',
          cancelled: 'Cancelled',
        },
      },
    },
    pay: {
      pay: 'Pay for the order',
      paying: 'Opening payment…',
      paid: 'The order is paid. Thank you!',
      pending: 'Waiting for the bank to confirm the payment…',
      pendingLong:
        'The bank has not confirmed yet. If the money was charged, the status will update by itself — check back in a couple of minutes.',
      failed: 'The payment did not go through. Your order is saved — please try again.',
      unpaid: 'The order is awaiting payment.',
      returned: 'The order is awaiting payment. If you have already paid, the status will update on its own.',
      notOpened: 'We could not open the payment page. Your order is saved — please try again.',
      stale:
        'The order is awaiting payment: the bank has not confirmed anything yet. If the money was already charged, check the status again or write to us — your order is saved.',
      check: 'Check status',
      unavailable: 'Online payment is not available right now. Your order is saved — the shop will contact you.',
      method: 'Payment method',
      cancelled: 'The order was cancelled: the payment did not arrive.',
      cancelledNote: 'The items are no longer reserved. You can put them back in the cart and place the order again.',
      cancelledRefund:
        'The order was cancelled. We will refund the money to your card — usually within a few days; if it has not arrived, contact the shop.',
      cancelledRefunded: 'The order was cancelled, the money has been refunded.',
      cancelledPlain: 'The order was cancelled.',
      returnRefund:
        'The order was returned. We will refund the money to your card — usually within a few days; if it has not arrived, contact the shop.',
      returnRefunded: 'The order was returned, the money has been refunded.',
      reorder: 'Order again',
      errReview:
        'The payment for this order is being checked — do not pay again. If it is not resolved within a day, contact the shop.',
      errConflict: 'The order is already paid or a payment is in progress. Refresh the page in a minute.',
      errProgress:
        'A payment for this order is already in progress — do not pay again. The status on this page will update as soon as the bank confirms it.',
      errPay: 'Could not open the payment. Try again or write to us — your order is saved.',
      errMethod: 'This method could not open the payment. Choose another one or write to us — your order is saved.',
      errBusy:
        'The payment through the earlier link may still go through. You can switch the method in about {min} min. If you have already paid, do not pay again — the status will update on its own.',
    },
  },
  search: {
    loading: 'Searching…',
    all: 'Show all results',
    emptyHint: 'Check the spelling or try another word.',
    suggestions: 'Suggestions',
  },
  badges: { hit: 'Hit', new: 'New', sale: 'Sale' },
  region: {
    title: 'Delivery region',
    note: 'It sets the currency and the shipping method.',
    confirm: 'Confirm',
  },
  actions: { quickAdd: 'Add to cart', undo: 'Undo', removed: 'Removed from cart' },
  footer: {
    lang: 'Language',
    currency: 'Currency',
    country: 'Country',
    care: 'Help',
    delivery: 'Shipping & payment',
    payment: 'Payment',
    returns: 'Returns',
    contacts: 'Contact',
    offer: 'Terms',
    privacy: 'Privacy',
    rights: 'All rights reserved',
    social: 'Social',
    toTop: 'Back to top',
    subscribeTitle: 'News by email',
    subscribeNote: 'New lines and restocks. No more than once a month.',
    subscribeCta: 'Subscribe',
    subscribeOk: 'Done. Check your inbox.',
    subscribeOff: 'The mailing list is not connected yet.',
    subscribeBad: 'Check the address — it looks like a typo.',
  },
  account: {
    title: 'Account',
    note: 'The account is not wired to a server yet: the layout is ready, but nothing is saved or sent anywhere.',
    signIn: 'Sign in',
    signUp: 'Create account',
    signOut: 'Sign out',
    sections: { profile: 'Profile', orders: 'Orders', addresses: 'Addresses', returns: 'Returns' },
    profile: {
      lead: 'The courier needs a name and a phone; the email is where the tracking number goes.',
      name: 'First name',
      surname: 'Last name',
      email: 'Email',
      phone: 'Phone',
      birthday: 'Date of birth',
      birthdayHint: 'Optional. Used only to send birthday wishes.',
      save: 'Save',
      security: 'Security',
      password: 'Password',
      passwordChange: 'Change password',
    },
    orders: {
      lead: 'Orders are neither invented nor staged: real ones will stand here — with a number, a status and a tracking number.',
      number: 'Order',
      date: 'Date',
      status: 'Status',
      sum: 'Total',
      track: 'Tracking number',
      items: 'Items',
      repeat: 'Order again',
      empty: 'No orders yet',
      emptyCta: 'To the catalogue',
    },
    addresses: {
      lead: 'A saved address does not have to be typed again with every order.',
      add: 'Add an address',
      main: 'Default',
      makeMain: 'Make default',
      recipient: 'Recipient',
      country: 'Country',
      city: 'City',
      street: 'Street, building, flat',
      zip: 'Postcode',
      phone: 'Phone',
      save: 'Save',
      cancel: 'Cancel',
      edit: 'Edit',
      remove: 'Delete',
      empty: 'No addresses yet',
    },
    returns: {
      lead: 'Lashes, adhesive and primer are personal-care goods: an opened package cannot be returned.',
      order: 'Order number',
      item: 'Item',
      reason: 'Reason',
      reasons: ['Wrong length', 'Wrong curl', 'Damaged package', 'Wrong item arrived', 'Something else'],
      comment: 'What happened',
      photos: 'Photos',
      photosHint: 'Drop files here or pick them from your device. Up to five frames.',
      photosPick: 'Choose files',
      photosRemove: 'Remove frame',
      send: 'Send the request',
      sent: 'Nothing was sent: return intake is not wired up yet.',
    },
    auth: {
      lead: 'Orders, addresses and returns live in the account.',
      email: 'Email',
      password: 'Password',
      passwordRepeat: 'Password again',
      forgot: 'Forgotten your password?',
      noAccount: 'No account? Create one',
      hasAccount: 'Already have an account? Sign in',
    },
  },
  promise: {
    shipping: 'CDEK: Russia, Belarus, Kazakhstan, Armenia, Kyrgyzstan',
    worldwide: 'Other countries — through our manager',
    cost: 'Cost is set at checkout',
  },
}

const ar: Dict = {
  meta: {
    title: 'GLASS — رموش ومستلزمات التركيب',
    description:
      'GLASS OWM — رموش عناقيد ولاصق وأدوات وعناية. شحن عبر CDEK إلى روسيا وبيلاروس وكازاخستان وأرمينيا وقيرغيزستان، وإلى بقية الدول عبر مدير المتجر.',
  },
  nav: {
    shop: 'المتجر',
    lashes: 'الرموش',
    care: 'العناية',
    tools: 'الأدوات',
    about: 'عن العلامة',
    skip: 'تخطٍ إلى المحتوى',
    search: 'بحث',
    searchHint: 'الاسم أو الطول أو التجعيد',
    cart: 'السلة',
    favorites: 'المفضلة',
    menu: 'القائمة',
    close: 'إغلاق',
    account: 'حسابي',
  },
  home: {
    marquee: 'ملحوظة · دقيقة · في كل مرة',
    announce: 'المجموعة الجديدة متوفرة الآن',
    heroLine: 'نظرة\nتأسر القلب',
    heroNote: 'إطلالة مثالية دون زيارة الصالون.',
    heroCta: 'اعثري على إطلالتكِ',
    bestTitle: 'ما يعود إليه الناس',
    newTitle: 'وصل حديثاً',
    categoriesTitle: 'الفئات',
    editorialTitle: 'دقة تُرى عن قرب',
    editorialBody:
      'العناقيد مرتّبة حسب الطول والتجعيد. لا تبحث اليد.',
    editorialCta: 'عن العلامة',
    all: 'كل المنتجات',
  },
  blocks: {
    featureKicker: 'ابدئي من هنا',
    featureCta: 'فتح المنتج',
    looksTitle: 'اعثري على إطلالتك',
    looks: [
      { name: 'NATURAL', effect: 'ناعمة وغير ملحوظة', spec: '8–11 مم · انحناء C · 10D' },
      { name: 'WISPY', effect: 'خفيفة بفراغات', spec: 'ميكس 8–14 مم · انحناء C' },
      { name: 'CAT EYE', effect: 'ممتدّة نحو الصدغ', spec: '14 مم · انحناء C و L' },
      { name: 'VOLUME', effect: 'كثيفة وواضحة', spec: '20D · شريط وميكس' },
    ],
    realTitle: 'كيف تبدو',
    realNote: 'أربع لقطات من تصوير العلامة: العلبة والخصلات والتطبيق والإطلالة النهائية.',
    realSteps: ['العلبة', 'العناقيد', 'الوجه', 'الإطلالة'],
    whyTitle: 'لماذا هذه الرموش',
    why: [
      { title: 'FLAT BASE', body: 'قاعدة مسطّحة تستقر على خط الرموش.' },
      { title: 'CARBON BLACK', body: 'أسود فحمي بلا أي مسحة أخرى.' },
      { title: '10D / 20D', body: 'كثافتان: أساس وتعبئة.' },
      { title: 'REUSABLE', body: 'خط FLAMBOYANCE مصنوع لإعادة الاستخدام.' },
    ],
    baTitle: 'قبل وبعد',
    baNote: 'صورتان للعين نفسها. بانتظار تصوير العلامة.',
    baBefore: 'قبل',
    baAfter: 'بعد',
    collectionsTitle: 'المجموعات',
    collectionsNote: 'ست مجموعات. لكل واحدة علبتها.',
    reviewsTitle: 'التقييمات',
    reviewsNote: 'لا شيء هنا مُختلق: تأتي تقييمات حقيقية بصورة واسم.',
    stepsTitle: 'طريقة الوضع',
    steps: [
      { title: 'اختاري المقاس', body: 'القصير للزاوية الداخلية والطويل للخارجية.' },
      { title: 'ضعي', body: 'قطرة على القاعدة، والعنقود تحت رمشكِ.' },
      { title: 'ثبّتي', body: 'اضغطي بالملقط واتركيه يتماسك.' },
    ],
    trustTitle: 'الجودة',
    trustNote: 'ما هو مؤكَّد. والباقي بانتظار العلامة.',
    trust: [
      { title: 'اللون', body: 'أسود فحمي' },
      { title: 'القاعدة', body: 'مسطّحة' },
      { title: 'الخامة', body: 'حرير صناعي' },
      { title: 'بلد الصنع', body: 'الصين' },
      { title: 'محتويات العلبة', body: 'رموش. اللاصق يُباع منفصلًا' },
      { title: 'الشهادات', body: BLANKS.data },
    ],
    finalTitle: 'عيناكِ.\nإطلالتكِ.',
    finalCta: 'اختاري رموشكِ',
    finderTitle: 'أو اختاري بدقة',
    finderExact: 'اختيار حسب الطول والانحناء',
    kitCta: 'تجهيز الطقم',
    kitDone: 'الطقم في السلة',
  },
  info: {
    about: {
      title: 'عن العلامة',
      lead: 'علامة احترافية لرموش العناقيد. أسّستها خبيرة المكياج سفيتلانا ليلاري عام 2021.',
      claim: 'افتحي عينيك على العالم.',
      body: [
        'GLASS EYELASHES نهج جديد تمامًا في صناعة رموش العناقيد، لخبيرات المكياج ولكل من تضع مكياجها بنفسها. كثافة فاخرة ولون أسود فحمي وانحناء مثالي — هذا ما نحن عليه.',
        'نجمع كل مزايا التركيب الفوري ونجعله بسيطًا ومتاحًا للجميع. كل خصلة ترتفع عن الشريط بنظافة، دون أن تفقد كثافتها.',
        'يختلف خطّا BASIC و CLASSIC في الكثافة: 10D و 20D. الأطوال 8 و11 و14 مم بانحناء C. وإلى جانبهما علب الميكس وشريط FLAMBOYANCE القابل لإعادة الاستخدام.',
      ],
    },
    contacts: {
      title: 'التواصل',
      lead: 'اكتبي إلينا في أي أمر — نردّ خلال ساعات العمل.',
      phone: 'الهاتف',
      address: 'العنوان',
    },
    delivery: {
      title: 'الشحن والدفع',
      lead: 'CDEK إلى روسيا وبيلاروس وكازاخستان وأرمينيا وقيرغيزستان. وإلى بقية الدول يرتّب مدير المتجر الطلب — راسلنا.',
      body: [
        'يوصل CDEK الطلب بمندوب إلى الباب أو إلى نقطة استلام. تُحتسب التكلفة عند إتمام الطلب حسب المدينة المختارة من القائمة.',
        'وإلى بقية الدول — أوزبكستان وأذربيجان وطاجيكستان وتركيا وإسبانيا والإمارات وغيرها — يرتّب مدير المتجر الطلب: يحسب تكلفة الشحن ويشرح طريقة الدفع.',
        'الدفع على الموقع — ببطاقة صادرة عن بنك روسي أو عبر نظام SBP؛ وللدول الأخرى — عبر مدير المتجر.{free}',
      ],
      free: 'الشحن مجاني عندما يبلغ مجموع المنتجات {sum} أو أكثر.',
      methodsTitle: 'ماذا وإلى أين',
      methodsCols: { name: 'الناقل', zone: 'إلى أين', time: 'المدة', cost: 'التكلفة' },
      methods: [
        {
          name: 'CDEK — مندوب',
          zone: 'روسيا وبيلاروس وكازاخستان وأرمينيا وقيرغيزستان',
          time: BLANKS.term,
          cost: 'عند إتمام الطلب، حسب العنوان',
        },
        {
          name: 'CDEK — نقطة استلام',
          zone: 'روسيا وبيلاروس وكازاخستان وأرمينيا وقيرغيزستان',
          time: BLANKS.term,
          cost: 'عند إتمام الطلب، أقل من المندوب',
        },
        {
          name: 'عبر مدير المتجر',
          zone: 'بقية الدول',
          time: 'يحدّدها المدير',
          cost: 'يحسبها المدير — راسلنا',
        },
      ],
    },
    returns: {
      title: 'الإرجاع',
      lead: 'تحدّد العلامة شروط الإرجاع.',
      body: [
        'الرموش واللاصق والبرايمر من مواد العناية الشخصية: لا تُرجَع العبوة بعد فتحها.',
        `آلية إرجاع غير المفتوح ومدّته: ${BLANKS.data}`,
      ],
    },
    privacy: {
      title: 'الخصوصية',
      lead: 'ما يحفظه الموقع ولماذا.',
      body: [
        'تبقى السلة والمفضلة والعملة والدولة داخل المتصفّح ولا تصل إلى أي خادم.',
        `المسؤول عن البيانات الشخصية: {legal} — {legalAddress}. تُعالَج البيانات الشخصية (الاسم ورقم الهاتف والبريد الإلكتروني وعنوان التسليم) لتنفيذ الطلب وتسليمه، وللرد على الاستفسارات، ولإبلاغ المشتري بحالة الطلب، وذلك بناءً على موافقته. ولا تُنقل البيانات إلى أطراف ثالثة، باستثناء شركات التوصيل وبالقدر اللازم لتسليم الطلب. يمكن سحب الموافقة في أي وقت برسالة إلى {email}، وتُحذف البيانات بعد السحب ما لم يوجد أساس قانوني آخر لحفظها.`,
      ],
    },
  },
  notFound: {
    title: 'الصفحة غير موجودة',
    note: 'الرابط قديم أو في العنوان خطأ إملائي.',
    cta: 'إلى المتجر',
    home: 'الرئيسية',
  },
  catalog: {
    title: 'المتجر',
    filters: 'التصفية',
    sort: 'الترتيب',
    sortPopular: 'الأكثر رواجاً',
    sortPriceUp: 'السعر من الأقل',
    sortPriceDown: 'السعر من الأعلى',
    sortNew: 'الأحدث',
    reset: 'مسح',
    apply: 'عرض',
    found: 'النتائج',
    toList: 'إلى أول القائمة',
    empty: 'لا توجد نتائج',
    emptyHint: 'أزل بعض عوامل التصفية أو غيّر البحث.',
    inStock: 'متوفر',
    outOfStock: 'نفد',
    availability: 'التوفر',
    price: 'السعر',
    category: 'الفئة',
    length: 'الطول',
    curl: 'التجعيد',
    volume: 'الكثافة',
    from: 'من',
    to: 'إلى',
        breadcrumbs: 'مسار التنقل',
    lead: 'رموش وعناية وأدوات من العلامة.',
    items: { zero: 'منتج', one: 'منتج', two: 'منتجان', few: 'منتجات', many: 'منتجًا', other: 'منتج' },
    active: 'المحدد',
    removeFilter: 'إزالة الفلتر',
    sections: 'أقسام الكتالوج',
    offline: 'الكتالوج غير متاح حالياً',
    offlineHint: 'لم تُحمَّل المنتجات. حدِّث الصفحة بعد دقيقة — أو راسلنا إذا تكرر ذلك.',
  },
  product: {
    add: 'أضف إلى السلة',
    added: 'في السلة',
    unavailable: 'نفد',
    description: 'الوصف',
    specs: 'التفاصيل',
    delivery: 'الشحن',
    care: 'العناية',
    related: 'يُشترى معه',
    gallery: 'الصور',
    zoom: 'عرض بملء الشاشة',
    prev: 'الصورة السابقة',
    next: 'الصورة التالية',
    photoBlank: '— صورة —',
    variant: 'الخيار',
    sku: 'رقم المنتج',
    rubPrice: 'الدفع بالروبل: {sum}',
    recent: 'شوهد مؤخراً',
    about: 'عن المنتج',
    usage: 'طريقة الاستخدام',
    usageBody: [
      'وزّعي اللاصق بالتساوي على طول شريط الرموش. استخدمي الملقط لوضع الخصلة على رموشك، ابدئي من المنتصف وتحرّكي بهدوء نحو الأطراف — هكذا يبقى التوزيع متساويًا.',
      'انزعي الرموش بلطف حتى لا تتضرّر رموشك الطبيعية. ليّني اللاصق أولًا بمزيل المكياج أو بزيت تجميلي.',
      'لا تشدّي الرموش — هذا ما يسبّب الضرر.',
    ],
    noGlue: 'اللاصق غير مرفق.',
    specMaterial: 'الخامة',
    specMaterialValue: 'حرير صناعي',
    specSkin: 'نوع البشرة',
    specSkinValue: 'لكل أنواع البشرة',
    specCountry: 'بلد التصنيع',
    specCountryValue: 'الصين',
    specMaker: 'الجهة المصنّعة',
  },
  favorites: {
    title: 'المفضلة',
    lead: 'ما تضع عليه قلباً يبقى هنا — على هذا الجهاز، دون تسجيل.',
    empty: 'لا شيء بعد',
    emptyHint: 'القلب على بطاقة المنتج يضعه جانباً لك.',
  },
  cart: {
    title: 'السلة',
    empty: 'السلة فارغة',
    toShop: 'إلى المتجر',
    item: 'المنتج',
    qty: 'الكمية',
    remove: 'إزالة',
    promo: 'رمز الخصم',
    promoApply: 'تطبيق',
    promoOk: 'تم تطبيق الرمز',
    promoLater: 'تم قبول رمز الخصم — سيظهر الخصم بعد اختيار طريقة التوصيل.',
    subtotal: 'المنتجات',
    shipping: 'الشحن',
    shippingFree: 'مجاني',
    shippingLater: 'يُحسب عند إتمام الطلب',
    total: 'الإجمالي',
    totalNoShipping: 'الإجمالي قبل الشحن',
    checkout: 'إتمام الطلب',
    country: 'الدولة',
    shippingManual: 'عبر مدير المتجر',
    pricePending: 'لم تُدرج أسعار الواجهة بعد، لذا لا يظهر الإجمالي هنا. يحسب المتجر السعر والشحن عند إتمام الطلب.',
  },
  checkout: {
    title: 'إتمام الطلب',
    lead: 'الأسعار والخصم والشحن يؤكّدها المتجر — والإجمالي أدناه هو ما أعاده.',
    back: 'العودة إلى السلة',
    contacts: 'بيانات المستلم',
    name: 'الاسم واللقب',
    email: 'البريد الإلكتروني',
    emailHint: 'به يجد المتجر طلبك ويرسل التأكيد.',
    phone: 'الهاتف',
    phoneHint: 'يحتاجه المندوب ونقطة الاستلام.',
    delivery: 'عنوان التسليم',
    courier: 'توصيل للباب',
    pvz: 'نقطة استلام CDEK',
    city: 'المدينة',
    cityHint: 'اكتب الاسم بالروسية، مثل «{city}»، واختره من القائمة.',
    cityEmpty: 'لا توجد هذه المدينة في CDEK',
    cityLatin: 'اكتب اسم المدينة بالروسية، مثل «{city}»',
    cityFailed: 'لم تُحمَّل قائمة المدن',
    address: 'الشارع والمبنى والشقة',
    pvzTitle: 'نقطة الاستلام',
    pvzNoCity: 'اختر المدينة من القائمة أولاً',
    pvzChoose: 'اختر نقطة استلام',
    pvzEmpty: 'لا توجد نقاط استلام CDEK في هذه المدينة',
    pvzFailed: 'لم تُحمَّل نقاط الاستلام',
    toCourier: 'التوصيل للباب بدلاً من ذلك',
    pvzLoading: 'جارٍ تحميل نقاط الاستلام…',
    pvzSearch: 'ابحث عن نقطة استلام',
    pvzSearchHint: 'الشارع، المترو، الرمز البريدي',
    pvzFound: 'النتائج: {n}',
    pvzNone: 'لا توجد نقاط مطابقة لبحثك',
    pvzShown: 'يُعرض {shown} من {total}',
    pvzMore: 'عرض {n} أخرى',
    pvzKind: { pvz: 'نقطة استلام', postamat: 'خزانة طرود' },
    pvzMetro: 'مترو',
    comment: 'ملاحظة على الطلب',
    commentHint: 'اختياري. ما يهمّ مُعِدّ الطلب أو المندوب معرفته.',
    payment: 'الدفع',
    paymentCod: 'عند الاستلام — للمندوب أو في نقطة الاستلام',
    paymentOnline: 'بالبطاقة المصرفية عبر الإنترنت',
    paymentOnlineNote:
      'بعد التأكيد تُفتح صفحة دفع آمنة. يُخصم المبلغ بالروبل، وتبقى بيانات الدفع لدى مزوّد خدمة الدفع ومصرفك ولا يتلقّاها المتجر.',
    paymentNote: 'يُخصم المبلغ بالروبل. تبقى بيانات الدفع لدى مزوّد خدمة الدفع ومصرفك ولا يتلقّاها المتجر.',
    paymentNone: 'الدفع الإلكتروني غير متاح الآن',
    paymentNoneNote: 'يمكنك إتمام الطلب: سيُحفظ طلبك وسيتواصل معك المتجر للاتفاق على الدفع.',
    providers: {
      tbank: { title: 'بالبطاقة المصرفية', note: 'الدفع عبر صفحة آمنة لبنك T-Bank' },
      prodamus: {
        title: 'بالبطاقة أو عبر SBP',
        note: 'الدفع عبر خدمة Prodamus: بطاقة صادرة عن بنك روسي أو نظام الدفع السريع الروسي SBP',
      },
    },
    providerOther: { title: 'الدفع الإلكتروني', note: 'الدفع عبر صفحة دفع آمنة' },
    submitPay: 'الانتقال إلى الدفع',
    summary: 'طلبك',
    gift: 'هدية',
    recalc: 'جارٍ الحساب…',
    deliveryWait: 'يُحسب بعد اختيار المدينة من القائمة',
    deliveryUnknown: 'تعذّر حساب الشحن إلى هذا العنوان. اختر طريقة أخرى أو راسلنا.',
    calcDelivery: 'جارٍ حساب الشحن…',
    currencyNote: 'سيخصم مصرفك المبلغ بالروبل. المبلغ بـ {cur} للاسترشاد فقط: يحوّل مصرفك الروبل إلى عملتك وفق سعره.',
    managerNote: 'يتّفق معك مدير المتجر على التكلفة وطريقة الدفع.',
    approx: '{sum} وفق سعر المتجر',
    toPay: 'المبلغ المستحق',
    submit: 'تأكيد الطلب',
    sending: 'جارٍ الإرسال…',
    agree: 'بتأكيد الطلب أنت توافق على شروط التوصيل والإرجاع وعلى معالجة بياناتك الشخصية.',
    badName: 'اكتب الاسم — حرفان على الأقل',
    badEmail: 'تحقّق من العنوان: يحتاج إلى @ ونقطة',
    badPhone: 'الرقم أقل من عشر خانات — تحقّق من مفتاح الدولة',
    badCity: 'اختر المدينة من القائمة',
    badAddress: 'اذكر الشارع والمبنى',
    badPvz: 'اختر نقطة الاستلام',
    errStock: 'نُفدت بعض المنتجات أثناء إتمامك للطلب. ارجع إلى السلة وقلّل الكمية.',
    errInvalid: 'لم يقبل المتجر الطلب. تحقّق من بيانات التواصل والعنوان، أو راسلنا وسنساعدك.',
    errUnavailable: 'هذه المنتجات لم تعد معروضة للبيع',
    errNetwork: 'لم يستجب المتجر. حاول مرة أخرى — الإرسال الثاني لن ينشئ طلباً ثانياً.',
    errQuote: 'لم يستجب المتجر، فلم تُحسب المبالغ.',
    errCountry: 'نرتّب التوصيل إلى هذه الدولة حالياً عبر مدير المتجر — راسلنا.',
    errNothingToPay: 'مجموع الطلب صفر، فلا يوجد ما يُدفع إلكترونياً. راسلنا وسنُتمّ الطلب يدوياً.',
    errPaymentsOff: 'الدفع الإلكتروني غير متاح الآن. راسلنا وسنُتمّ الطلب يدوياً.',
    errPromo: 'رمز الخصم لا ينطبق على هذا الطلب. احذفه أو تحقّق من شروط العرض.',
    errOff: 'إتمام الطلب غير موصول بعد. راسلنا وسنجمع الطلب يدوياً.',
    errStockItems: 'غير متوفر: {items}. احذف المنتج أو قلّل الكمية في السلة.',
    promoReasons: {
      not_found: 'لا يوجد رمز خصم كهذا.',
      inactive: 'لا يوجد رمز خصم كهذا، أو أنه غير فعّال الآن.',
      not_started: 'لم يبدأ العرض الخاص بهذا الرمز بعد.',
      expired: 'انتهت صلاحية رمز الخصم.',
      below_min_total: 'مجموع الطلب أقل من الحد الأدنى لهذا الرمز.',
      below_min_qty: 'عدد المنتجات في الطلب أقل مما يتطلّبه هذا الرمز.',
      usage_limit_reached: 'استُنفد حدّ استخدام رمز الخصم.',
      per_customer_limit_reached: 'لقد استخدمت هذا الرمز من قبل.',
      invalid_kind: 'رمز الخصم هذا لا ينطبق على الطلب.',
    },
    promoDrop: 'احذفه ليُنشأ الطلب دون خصم.',
    promoNoGain: 'رمز الخصم صالح، لكنه لا يمنح خصمًا على هذا الطلب.',
    promoPending: 'تغيّر رمز الخصم في الحقل — اضغط «تطبيق».',
    recent: {
      title: 'طلبك {number} مُسجَّل',
      note: 'إذا لم يتم الدفع فيمكنك الدفع من صفحة الطلب — وفيها حالته أيضاً.',
      open: 'الانتقال إلى الطلب',
      more: 'طلبات أخرى خلال اليوم:',
    },
    manual: {
      title: 'نرتّب التوصيل إلى {country} حالياً عبر مدير المتجر',
      note: 'راسلنا أو اتصل بنا: سيحسب المدير تكلفة الشحن ويشرح لك طريقة دفع الطلب.',
      write: 'راسل المدير',
      writeNote: 'تُفتح رسالة فيها محتويات السلة.',
      subject: 'طلب GLASS: {country}',
      intro: 'مرحباً! أودّ الطلب مع التوصيل إلى {country}:',
      ask: 'الاسم والهاتف والمدينة وعنوان التسليم:',
    },
    done: {
      title: 'تم استلام الطلب',
      cancelledTitle: 'أُلغي الطلب',
      number: 'رقم الطلب',
      sum: 'مبلغ الطلب',
      lead: 'سنتواصل معك لتأكيد المحتويات وموعد التسليم.',
      note: 'رابط الطلب محفوظ في هذا المتصفّح: من هذا الجهاز تُفتح الحالة دون رقم أو مفتاح.',
      track: 'حالة الطلب',
      toShop: 'العودة إلى الكتالوج',
    },
    status: {
      title: 'الطلب',
      state: 'حالة الطلب',
      payment: 'الدفع',
      shipping: 'التوصيل',
      track: 'رقم التتبّع',
      city: 'المدينة',
      items: 'محتويات الطلب',
      sum: 'الإجمالي',
      placed: 'تاريخ الطلب',
      loading: 'جارٍ تحميل الطلب…',
      notFound: 'لم يُعثر على الطلب. تحقّق من الرقم أو افتح الرابط من البريد — فيه مفتاح الوصول.',
      noToken: 'هذا الطلب أُنشئ في متصفّح آخر. افتح الرابط من بريد الطلب.',
      retry: 'إعادة المحاولة',
      refundDue: 'بانتظار الاسترداد',
      refunded: 'تم الاسترداد',
      codes: {
        order: {
          new: 'جديد',
          awaiting_payment: 'بانتظار الدفع',
          paid: 'مدفوع',
          packed: 'جاهز للشحن',
          shipped: 'تم الشحن',
          delivered: 'تم التسليم',
          completed: 'مكتمل',
          cancelled: 'ملغى',
          refunded: 'مُرتجع',
        },
        payment: {
          pending: 'بانتظار الدفع',
          authorized: 'محجوز لدى البنك',
          paid: 'مدفوع',
          failed: 'لم ينجح',
          refunded: 'تم الاسترداد',
        },
        delivery: {
          pending: 'بانتظار الشحن',
          registered: 'مسجَّل لدى شركة التوصيل',
          in_transit: 'في الطريق',
          delivered: 'تم التسليم',
          returned: 'مُرتجع',
          cancelled: 'ملغى',
        },
      },
    },
    pay: {
      pay: 'ادفع ثمن الطلب',
      paying: 'جارٍ فتح صفحة الدفع…',
      paid: 'تم دفع الطلب. شكرًا لك!',
      pending: 'ننتظر تأكيد الدفع من البنك…',
      pendingLong:
        'لم يؤكد البنك بعد. إذا خُصم المبلغ فستتحدث الحالة تلقائيًا — عد إلى هنا بعد دقيقتين.',
      failed: 'لم يتم الدفع. طلبك محفوظ — حاول مرة أخرى.',
      unpaid: 'الطلب بانتظار الدفع.',
      returned: 'الطلب بانتظار الدفع. إذا كنت قد دفعت بالفعل فستتحدّث الحالة تلقائياً.',
      notOpened: 'تعذّر فتح صفحة الدفع. طلبك محفوظ — حاول مرة أخرى.',
      stale:
        'الطلب بانتظار الدفع: لم يصلنا تأكيد من البنك بعد. إذا خُصم المبلغ بالفعل فتحقّق من الحالة مرة أخرى أو راسلنا — طلبك محفوظ.',
      check: 'تحقّق من الحالة',
      unavailable: 'الدفع الإلكتروني غير متاح الآن. طلبك محفوظ — سيتواصل معك المتجر.',
      method: 'طريقة الدفع',
      cancelled: 'أُلغي الطلب: لم يصل الدفع.',
      cancelledNote: 'لم تعد المنتجات محجوزة. يمكنك إعادتها إلى السلة وإنشاء الطلب من جديد.',
      cancelledRefund:
        'أُلغي الطلب. سنعيد المبلغ إلى بطاقتك — عادةً خلال بضعة أيام؛ وإن لم يصل فتواصل مع المتجر.',
      cancelledRefunded: 'أُلغي الطلب، وأُعيد المبلغ.',
      cancelledPlain: 'أُلغي الطلب.',
      returnRefund:
        'أُرجع الطلب. سنعيد المبلغ إلى بطاقتك — عادةً خلال بضعة أيام؛ وإن لم يصل فتواصل مع المتجر.',
      returnRefunded: 'أُرجع الطلب، وأُعيد المبلغ.',
      reorder: 'اطلب من جديد',
      errReview:
        'الدفع لهذا الطلب قيد المراجعة — لا تدفع مرة أخرى. إذا لم تُحلّ المسألة خلال يوم فتواصل مع المتجر.',
      errConflict: 'الطلب مدفوع بالفعل أو أن الدفع جارٍ الآن. حدّث الصفحة بعد دقيقة.',
      errProgress:
        'الدفع لهذا الطلب جارٍ بالفعل — لا تدفع مرة أخرى. ستتحدّث الحالة في هذه الصفحة فور تأكيد البنك.',
      errPay: 'تعذّر فتح صفحة الدفع. حاول مرة أخرى أو راسلنا — طلبك محفوظ.',
      errMethod: 'تعذّر فتح الدفع بهذه الطريقة. اختر طريقة أخرى أو راسلنا — طلبك محفوظ.',
      errBusy:
        'قد يكتمل الدفع عبر الرابط السابق. يمكنك تغيير طريقة الدفع بعد نحو {min} دقيقة. إذا كنت قد دفعت بالفعل فلا تدفع مرة أخرى — ستتحدّث الحالة تلقائياً.',
    },
  },
  search: {
    loading: 'جارٍ البحث…',
    all: 'عرض كل النتائج',
    emptyHint: 'تحقّق من الإملاء أو جرّب كلمة أخرى.',
    suggestions: 'الاقتراحات',
  },
  badges: { hit: 'الأكثر مبيعاً', new: 'جديد', sale: 'خصم' },
  region: {
    title: 'منطقة الشحن',
    note: 'تحدّد العملة وطريقة الشحن.',
    confirm: 'تأكيد',
  },
  actions: { quickAdd: 'أضف إلى السلة', undo: 'تراجع', removed: 'أُزيل من السلة' },
  footer: {
    lang: 'اللغة',
    currency: 'العملة',
    country: 'الدولة',
    care: 'المساعدة',
    delivery: 'الشحن والدفع',
    payment: 'الدفع',
    returns: 'الإرجاع',
    contacts: 'التواصل',
    offer: 'الشروط',
    privacy: 'الخصوصية',
    rights: 'جميع الحقوق محفوظة',
    social: 'التواصل الاجتماعي',
    toTop: 'إلى الأعلى',
    subscribeTitle: 'رسائل عن الجديد',
    subscribeNote: 'خطوط جديدة ووصول جديد. مرة في الشهر على الأكثر.',
    subscribeCta: 'اشتراك',
    subscribeOk: 'تم. تفقّدي بريدكِ.',
    subscribeOff: 'القائمة البريدية غير مفعّلة بعد.',
    subscribeBad: 'تحقّقي من العنوان — يبدو أن فيه خطأً.',
  },
  account: {
    title: 'حسابي',
    note: 'الحساب غير موصول بخادم بعد: التصميم جاهز، لكن لا شيء يُحفَظ أو يُرسَل.',
    signIn: 'تسجيل الدخول',
    signUp: 'إنشاء حساب',
    signOut: 'تسجيل الخروج',
    sections: { profile: 'الملف', orders: 'الطلبات', addresses: 'العناوين', returns: 'الإرجاع' },
    profile: {
      lead: 'المندوب يحتاج الاسم والهاتف، والبريد هو مكان وصول رقم التتبّع.',
      name: 'الاسم',
      surname: 'اسم العائلة',
      email: 'البريد الإلكتروني',
      phone: 'الهاتف',
      birthday: 'تاريخ الميلاد',
      birthdayHint: 'اختياري. للتهنئة فقط.',
      save: 'حفظ',
      security: 'الأمان',
      password: 'كلمة المرور',
      passwordChange: 'تغيير كلمة المرور',
    },
    orders: {
      lead: 'الطلبات ليست مُختلَقة ولا موضوعة: ستقف هنا طلبات حقيقية — برقم وحالة ورقم تتبّع.',
      number: 'الطلب',
      date: 'التاريخ',
      status: 'الحالة',
      sum: 'الإجمالي',
      track: 'رقم التتبّع',
      items: 'المحتويات',
      repeat: 'إعادة الطلب',
      empty: 'لا توجد طلبات بعد',
      emptyCta: 'إلى الكتالوج',
    },
    addresses: {
      lead: 'العنوان المحفوظ لا يُكتَب من جديد مع كل طلب.',
      add: 'إضافة عنوان',
      main: 'الافتراضي',
      makeMain: 'جعله الافتراضي',
      recipient: 'المستلم',
      country: 'الدولة',
      city: 'المدينة',
      street: 'الشارع والمبنى والشقة',
      zip: 'الرمز البريدي',
      phone: 'الهاتف',
      save: 'حفظ',
      cancel: 'إلغاء',
      edit: 'تعديل',
      remove: 'حذف',
      empty: 'لا توجد عناوين بعد',
    },
    returns: {
      lead: 'الرموش واللاصق والبرايمر من مواد العناية الشخصية: لا تُرجَع العبوة بعد فتحها.',
      order: 'رقم الطلب',
      item: 'المنتج',
      reason: 'السبب',
      reasons: ['الطول غير مناسب', 'الانحناء غير مناسب', 'العبوة تالفة', 'وصل منتج آخر', 'سبب آخر'],
      comment: 'ماذا حدث',
      photos: 'الصور',
      photosHint: 'اسحب الملفات إلى هنا أو اخترها من جهازك. حتى خمس صور.',
      photosPick: 'اختيار الملفات',
      photosRemove: 'إزالة الصورة',
      send: 'إرسال الطلب',
      sent: 'لم يُرسَل شيء: استقبال طلبات الإرجاع غير موصول بعد.',
    },
    auth: {
      lead: 'الطلبات والعناوين والإرجاع تُحفَظ في الحساب.',
      email: 'البريد الإلكتروني',
      password: 'كلمة المرور',
      passwordRepeat: 'كلمة المرور مرة أخرى',
      forgot: 'نسيت كلمة المرور؟',
      noAccount: 'لا تملك حساباً؟ أنشئ حساباً',
      hasAccount: 'لديك حساب؟ سجّل الدخول',
    },
  },
  promise: {
    shipping: 'CDEK: روسيا وبيلاروس وكازاخستان وأرمينيا وقيرغيزستان',
    worldwide: 'بقية الدول — عبر مدير المتجر',
    cost: 'التكلفة عند إتمام الطلب',
  },
}

export const CONTENT: Record<Locale, Dict> = { ru, en, ar }
