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
import type { SocialLink } from './seller-links'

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

/** Продавец, как его показывает витрина. `null` — поле в админке пустое. */
export type Seller = {
  phone: string | null
  email: string | null
  address: string | null
  /** Реквизиты одной строкой: «ИП …, ОГРНИП …, ИНН …». */
  legal: string | null
  /** Юридический адрес — им подписан оператор персональных данных. */
  legalAddress: string | null
  /**
   * Instagram, WhatsApp, Telegram и ВКонтакте из «Соцсетей» в настройках
   * админки (lib/seller-links, пачки 10г и 16): в подвале, для «Написать
   * менеджеру» и заказа через менеджера.
   */
  instagram: SocialLink | null
  whatsapp: SocialLink | null
  telegram: SocialLink | null
  vk: SocialLink | null
}

/**
 * Как связаться с магазином там, где покупательнице нужен живой человек
 * (`SellerContacts`): телефон и почта, а где есть — соцсети из админки.
 * Реквизиты сюда не входят: эти поля уходят в разметку клиентских частей.
 */
export type ShopContacts = Pick<Seller, 'phone' | 'email'> &
  Partial<Pick<Seller, 'instagram' | 'whatsapp' | 'telegram' | 'vk'>>

/** Контакты для клиентских частей — без реквизитов: только то, что `SellerContacts` показывает. */
export function shopContactsOf(s: Seller): ShopContacts {
  return { phone: s.phone, email: s.email, instagram: s.instagram, whatsapp: s.whatsapp, telegram: s.telegram, vk: s.vk }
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
  // Тот же аккаунт, что в подвале (`SOCIAL`); мессенджеры без настроек не выдумываем.
  instagram: { href: 'https://www.instagram.com/glass.eyelashes/', label: '@glass.eyelashes' },
  whatsapp: null,
  telegram: null,
  vk: null,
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
    /** Подсказка поиска, когда изгиб есть в данных (`curlsOf`). */
    searchHint: string
    /** Та же подсказка без изгиба: обещать поиск по тому, чего нет в данных, нельзя (З-3). */
    searchHintShort: string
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
    /**
     * Настоящие отзывы покупательниц. Выдумывать их бриф запрещает прямо,
     * поэтому пока массив пуст и блока отзывов на витрине нет вовсе (аудит
     * E-02: раньше там стояли рамки «— ОТЗЫВ —»). Появятся тексты — вписать
     * сюда, на каждом языке свои: непустой массив и включает блок.
     * `photo` — путь к кадру в public/media, если покупательница его дала.
     */
    reviews: { text: string; name: string; photo?: string }[]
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
    /** Он же, когда в данных есть только длина. */
    finderLength: string
    /** Он же, когда в данных есть только изгиб. */
    finderCurl: string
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
    contacts: { title: string; lead: string; phone: string; address: string; seller: string }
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
    returns: {
      title: string
      lead: string
      body: string[]
      /**
       * Действие в конце страницы — письмо продавцу. Формы возврата на сайте
       * нет: прежняя кнопка вела в форму, которая ничего не отправляла (E-04).
       */
      write: string
      /** Тема письма; `{number}` — последний заказ этого браузера или пусто. */
      subject: string
      /** Заготовка письма: что сообщить о возврате; `{number}` — как в теме. */
      mailBody: string
      /**
       * После нажатия на «Написать о возврате» (пачка 16): почтовая программа
       * открывается не у всех — в Chrome без настроенной почты `mailto:` не
       * делает ничего. Тогда адрес и письмо копируют в любую почту.
       */
      noMail: string
      copyAddress: string
      copyLetter: string
      copied: string
      copyFailed: string
    }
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
    /**
     * Карточка товара, у которого не загрузилась только своя карточка, а
     * каталог работает (М-1, пачка 9а+++).
     */
    cardOffline: string
    cardOfflineHint: string
  }
  product: {
    add: string
    added: string
    unavailable: string
    /**
     * «Нет в наличии» — не тупик (пачка 10г, Т6): «Написать менеджеру» и
     * контакты. Остаток мог держать неоплаченный заказ, а товар — вернуться.
     * `askSubject` — тема письма и текст WhatsApp, `{item}` — товар и вариант.
     */
    ask: string
    askNote: string
    askSubject: string
    description: string
    specs: string
    delivery: string
    care: string
    related: string
    gallery: string
    zoom: string
    prev: string
    next: string
    variant: string
    sku: string
    /**
     * Под ценой не в рублях: сколько спишут на самом деле. `{sum}` — цена
     * прайса в рублях; цена над ней — справочная, со знаком «≈» (аудит E-18).
     */
    rubPrice: string
    /**
     * Цена в рублях для страны через менеджера: оплату и валюту согласует он, и
     * «оплата в рублях» была бы обещанием, которого нет (Н-3). `{sum}` — сумма.
     */
    rubList: string
    /** Чей курс у справочной цены — как в корзине и на оформлении (Н-3). */
    rateNote: { cbr: string; manual: string; rough: string }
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
    /**
     * Почему принятый код не дал скидки — по его виду (`promo.kind`, аудит
     * A-08 Б): бесплатная доставка до выбора города; бесплатная доставка, когда
     * доставка и так бесплатна; процент, сумма или «N по цене M» не на эти товары.
     */
    promoFreeLater: string
    /** Бесплатная доставка, город выбран, а стоимость не посчитана (СДЭК не ответил). */
    promoFreePending: string
    promoFreeAnyway: string
    promoNoEffect: string
    /**
     * Второй код поверх действующего (пачка 16): на заказ — один промокод.
     * `{code}` — код, который действует сейчас; у кнопок — код из поля и он же.
     */
    promoOne: string
    promoSwap: string
    promoKeep: string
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
    /**
     * Каталог прочитан не целиком (аудит E-05), и части строк корзины нечего
     * показать: они не сняты и не пропали, а не загрузились — в корзине и на
     * оформлении. Такие строки видны заглушкой (`unread`) с «Убрать», а заказ
     * можно оформить и без них (пачка 9а++). Рядом — кнопка `refresh`.
     */
    partial: string
    /** «Обновить страницу» — перечитать каталог, когда часть корзины не загрузилась. */
    refresh: string
    /**
     * Та же кнопка, пока не истёк срок кэша страницы (пачка 9а4): раньше
     * перезагрузка отдавала ту же копию, и кнопка выглядела мёртвой. `{n}` —
     * секунды.
     */
    refreshIn: string
    /** Пометка у строки, чья карточка не загрузилась. */
    unread: string
    /**
     * В корзине остались только строки, чьи карточки не загрузились, а каталог
     * при этом работает (М-3, пачка 9а+++): это не «каталог недоступен».
     */
    unreadOnly: string
    /** Под суммой, когда в корзине есть незагрузившиеся строки: сумма — без них. */
    partialTotal: string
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
    /**
     * Блок «Как будете платить» (пачка 11, решение владельца 06.11.2026): чем
     * платить, решает покупательница, а не страна доставки. Показывается,
     * только когда админка прислала иностранный вариант (lib/pay-options,
     * `choiceShown`); иначе — прежний блок «Оплата».
     */
    payHow: string
    /**
     * Варианты по валюте списания. `other` — валюта, для которой слов здесь
     * нет (`{cur}` — её код): админка может включить её раньше, чем витрина.
     */
    payOptions: {
      card: string
      sbp: string
      USD: string
      EUR: string
      other: string
      /** Кому подходит вариант в валюте и что делать остальным. */
      foreignNote: string
      /** Минимум варианта, пока заказ его проходит: {min}. */
      minNote: string
      /** Заказ ниже минимума: {min}, {sum}. */
      below: string
      /** СБП через Т-Банк: способ выбирают на странице банка. */
      sbpForm: string
      /** Тестовый терминал: деньги не спишутся. */
      testNote: string
      /** Выбранный вариант стал недоступен. */
      moved: string
    }
    /**
     * Подпись курса у суммы в валюте: `{date}` — дата курса, `{unit}` — «1 $»,
     * `{rate}` — рублей за единицу. `cbr` — курс ЦБ, `manual` — задан в админке.
     */
    rate: { cbr: string; manual: string }
    /** Под вариантами: списывается названная сумма в валюте варианта; где остаются платёжные данные. */
    payOptionsNote: string
    /** Кнопка оформления, когда после неё — страница банка. */
    submitPay: string
    summary: string
    gift: string
    recalc: string
    /** Доставка ещё не посчитана: города нет. */
    deliveryWait: string
    /** Расчёт был нужен и не удался — оформить нельзя. */
    deliveryUnknown: string
    /**
     * Не удался, потому что заказ не проходит по весу или размеру одной посылки
     * СДЭК (`delivery.reason: package_limit`, пачка 16): уменьшить количество или
     * оформить через менеджера.
     */
    deliveryTooBig: string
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
    /**
     * Справочная сумма в валюте витрины под рублёвым итогом. `{sum}` — она, уже
     * со знаком «≈». По чьему курсу (сквозная проверка сдачи, С-1, `approxKey`):
     * `approx` — ручной курс магазина, `approxCbr` — ЦБ, `approxRough` — курса в
     * админке нет, запасной зашитый: ориентировочно.
     */
    approx: string
    approxCbr: string
    approxRough: string
    /** Итог с доставкой, когда цены на витрине не в рублях: сумма списания, а не «итого». */
    toPay: string
    submit: string
    sending: string
    agree: string
    badName: string
    badEmail: string
    /**
     * Почта по виду верна, но не латиницей («имя@почта.рф»): админка такой не
     * примет (аудит A-20), и «нужны собака и точка» тут не помогает.
     */
    badEmailLatin: string
    badPhone: string
    badCity: string
    badAddress: string
    badPvz: string
    errStock: string
    errInvalid: string
    errUnavailable: string
    errNetwork: string
    /**
     * Магазин не подтвердил названные позиции (повторное ревью 9а8, П-1):
     * заказ разворачивал их по копии соответствия, а админка их не приняла —
     * это не «снято», а «повторите». `{items}` — названия через запятую.
     */
    errRetryItems: string
    /** Расчёт корзины не пришёл. Не `errNetwork`: тот про повторную отправку заказа. */
    errQuote: string
    /**
     * Расчёт не пришёл из-за названных позиций (третье ревью 9а8): магазин их не
     * подтвердил — повторить позже или убрать. `{items}` — названия через запятую.
     */
    errQuoteItems: string
    /**
     * Слишком много запросов (429 лимита витрины или ключа админки, аудит
     * D-02): это не «магазин не ответил», а «подождите». `{wait}` — срок
     * словами (`wait`, lib/checkout-pay `waitFor`).
     */
    errRate: string
    /** Единицы срока для `{wait}`: `{n}` — число секунд или минут. */
    wait: { sec: string; min: string }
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
     * После названия позиции без остатка, когда админка назвала остаток
     * (`stockLeft`, пачка 10г, Н5): «Нет в наличии: Ресницы (осталось 2 шт.)».
     */
    stockLeft: string
    /**
     * Позиции сняты с продажи (`inactive`, `product_not_found`,
     * `variant_not_found` в расчёте; slug не из каталога, аудит A-11): уменьшение
     * количества не поможет, только убрать. `{items}` — названия через запятую.
     */
    errGoneItems: string
    /**
     * Часть строк корзины не загрузилась (пачка 9а++): в заказ они не войдут и
     * останутся в корзине, итог — без них. Над формой и у кнопки, рядом —
     * `sendWithout` и «Обновить страницу».
     */
    partialSend: string
    /** «Оформить без них» — согласие оформить заказ без незагрузившихся строк. */
    sendWithout: string
    /** Пометка у такой строки в составе заказа. */
    unreadRow: string
    /**
     * Почему не принят промокод (`promoReason`, docs/21 §2 админки) — вместо
     * общего `errPromo`, а следом `promoDrop`: оформить можно и без него.
     */
    promoReasons: Record<PromoReason, string>
    promoDrop: string
    /** Доставка выбрана, код действует, а скидки к заказу не дал (доставка и так бесплатна). */
    promoNoGain: string
    /** Заказ через менеджера: поля города нет, код уходит в заявке. */
    promoManager: string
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
     * Письмо менеджеру с корзиной — запасной путь заказа через менеджера:
     * кнопка появляется, когда заявка в админку не ушла (ManagerOrderForm,
     * тексты самой заявки — lib/manager-order). `{country}` в `intro` — название
     * после предлога («в Испанию»), в `subject` — как в списке стран.
     */
    manual: {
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
      /** Ключ к заказу лежит в этом браузере — тогда и только тогда (Т7). */
      note: string
      /**
       * Ключа к заказу в этом браузере нет — банк вернул в другой браузер или
       * ссылку открыли на другом устройстве (Т7): статус здесь не прочитать.
       * Рядом контакты магазина.
       */
      noKey: string
      /** Заголовок вместо «заказ принят», когда ключа к заказу в этом браузере нет (пачка 16). */
      noKeyTitle: string
      /** `/checkout/done` без номера заказа (Н14): «заказ принят» было неправдой. */
      noNumberTitle: string
      noNumber: string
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
      /**
       * Оплата не в рублях (пачка 11): `{sum}` — в валюте оплаты, `{rub}` —
       * сумма заказа в рублях и подпись курса. `paidIn` — деньги пришли,
       * `dueIn` — оплату в валюте начинали, денег пока нет.
       */
      paidIn: string
      dueIn: string
      placed: string
      loading: string
      notFound: string
      noToken: string
      retry: string
      /**
       * Повтор по прежнему ключу заказа, а заказ с тех пор поправлен (аудит
       * A-21 Б): админка вернула заказ, созданный первой попыткой, с прежними
       * данными. Над страницей заказа, на которую ведёт оформление.
       */
      changed: string
      /**
       * То же, но заказ мог создать и последний вариант: попытки под ключом
       * уходили и с ним, и с прежним (пачка 9а+). Нейтрально: «проверьте
       * состав и адрес ниже».
       */
      repeatCheck: string
      /**
       * Ячейка «Оплата» закрытого заказа вместо подписи админки (lib/checkout-pay,
       * `paymentCell`): деньги пришли, а заказ отменён или возвращён — «Ожидает
       * возврата», а не «Оплачен» рядом с «деньги вернём»; возврат отмечен — «Возвращено».
       */
      refundDue: string
      refunded: string
      /**
       * Ячейка «Оплата» (lib/order-facts, `payCellOf`): деньги пришли после
       * отмены и магазин учёл их в новом заказе; деньги пришли, не сошлись и
       * ждут решения магазина (пачка 10а).
       */
      kept: string
      review: string
      /**
       * Доставка заказа (С-4, Н8): способ словами витрины (подпись админки —
       * только по-русски), адрес курьера или пункт выдачи, трек ссылкой на
       * отслеживание СДЭК, а пока номера нет — `trackSoon`.
       */
      method: string
      /** `arranged` — доставка по договорённости с менеджером (ручной заказ, С-2 сквозной проверки). */
      methods: { courier: string; pvz: string; postamat: string; pickup: string; arranged: string }
      /** Под способом «по договорённости»: трека СДЭК не будет, срок и способ согласует менеджер. */
      arrangedNote: string
      /** То же, когда менеджер уже дал номер: он на экране, «сообщит сам» было бы неправдой. */
      arrangedTrackNote: string
      /** Заказ отгружен, доставлен или завершён, номера нет: ждать нечего, только контакты. */
      arrangedDoneNote: string
      /** Заказ открыт, а посылка возвращается или отправка отменена (`deliveryTrouble`). */
      deliveryReturned: string
      deliveryCancelled: string
      /** Отправка отменена, а заказ не оплачен: написать менеджеру, иначе заказ может отмениться сам (автоотмена не смотрит на доставку). */
      deliveryCancelledUnpaid: string
      /** Заказ не прочитан: сбой связи или админки. Не про отправку заказа — его уже оформили. */
      errLoad: string
      address: string
      point: string
      /** Пункт выдачи без адреса — код с подписью, а не голый «MSK2» (С-3). `{code}` — код. */
      pointCode: string
      trackSoon: string
      trackOpen: string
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
      /** Под кнопкой «Оплатить»: нечем платить или оплата не проходит — к живому человеку. */
      help: string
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
      /** Отменил магазин (`cancelReason: shop`, Н10). Рядом контакты магазина. */
      cancelledShop: string
      /**
       * Деньги пришли за уже отменённый заказ (`latePayment`, Т1): вернём —
       * контакты и без «Оформить заново»; вернули — «Оформить заново»; учтены
       * в новом заказе — контакты.
       */
      lateRefund: string
      lateRefunded: string
      lateKept: string
      /**
       * Деньги пришли, но не сошлись и ждут решения магазина
       * (`paymentUnderReview`, Н1): без «Оплатить» и без «обновится сам».
       */
      review: string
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
      /** Вариант оплаты в валюте выключен или курса нет (`422 option_unavailable`, пачка 11). */
      errOption: string
      /** Заказ ниже минимума варианта: {min}, {sum}. */
      errBelowMin: string
      /** Сменить способ сейчас, если прежней ссылкой оплатить не вышло. */
      replaceLive: string
      replaceNote: string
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
  /**
   * `manager` — под выбором страны, когда заказ туда оформляет менеджер
   * (`servedOnline` — нет, и «Другая страна», Т3): чтобы это не стало
   * новостью только на оформлении.
   */
  region: { title: string; note: string; manager: string; confirm: string }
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
    /** Админка ответила, что адрес уже подписан (409). */
    subscribeAlready: string
    /** Слишком много попыток (429). `{wait}` — срок, единицы — `checkout.wait`. */
    subscribeRate: string
    /** Админка не ответила или отказала — не «не подключено», а «не получилось». */
    subscribeFail: string
  }
  /**
   * «Мои заказы» — заказы, оформленные в этом браузере (lib/orders-store).
   * Кабинета со входом у магазина нет: заказ оформляется гостем, открывает
   * его ключ из письма или из хранилища браузера. Раньше здесь стоял муляж
   * кабинета — вход с любым паролем, выдуманные заказы и кнопки без действий
   * (аудит E-04).
   */
  account: {
    title: string
    lead: string
    /** Где искать заказ, которого нет в списке: ссылка из письма. */
    mail: string
    /** `{date}` — когда заказ оформлен в этом браузере. */
    placed: string
    open: string
    empty: string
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
    searchHintShort: 'Название, длина',
    cart: 'Корзина',
    favorites: 'Избранное',
    menu: 'Меню',
    close: 'Закрыть',
    account: 'Мои заказы',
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
      { name: 'NATURAL', effect: 'Мягкий, незаметный', spec: '8–11 мм · 10D' },
      { name: 'WISPY', effect: 'Воздушный, с просветом', spec: 'микс 8–14 мм' },
      { name: 'CAT EYE', effect: 'Удлинённый к виску', spec: '14 мм' },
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
    baNote: 'Пара кадров одного глаза.',
    baBefore: 'До',
    baAfter: 'После',
    collectionsTitle: 'Коллекции',
    collectionsNote: 'Каждая — своя коробка.',
    reviewsTitle: 'Отзывы',
    reviews: [],
    stepsTitle: 'Как наносить',
    steps: [
      { title: 'Подбери размер', body: 'Короткие — во внутренний угол, длинные — во внешний.' },
      { title: 'Нанеси', body: 'Каплю клея на основание, пучок — под свою ресницу.' },
      { title: 'Зафиксируй', body: 'Прижми пинцетом и дай схватиться.' },
    ],
    trustTitle: 'Качество',
    trustNote: 'То, что подтверждено.',
    trust: [
      { title: 'Цвет', body: 'Угольно-чёрный' },
      { title: 'Основание', body: 'Плоское' },
      { title: 'Материал', body: 'Синтетический шёлк' },
      { title: 'Производство', body: 'Китай' },
      { title: 'Комплектация', body: 'Ресницы. Клей отдельно' },
    ],
    finalTitle: 'Твой взгляд.\nТвой образ.',
    finalCta: 'Выбрать ресницы',
    finderTitle: 'Или подберите точнее',
    finderExact: 'Подбор по длине и изгибу',
    finderLength: 'Подбор по длине',
    finderCurl: 'Подбор по изгибу',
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
      seller: 'Продавец',
    },
    delivery: {
      title: 'Доставка и оплата',
      lead: 'По России, Беларуси, Казахстану, Армении и Кыргызстану — СДЭК. В другие страны заказ оформляет менеджер: напишите нам.',
      body: [
        'СДЭК везёт заказ курьером до двери или до пункта выдачи. Срок доставки СДЭК зависит от города. Стоимость покажем при оформлении — после выбора города из списка, а срок подтвердим после заказа.',
        'В остальные страны — Узбекистан, Азербайджан, Таджикистан, Турцию, Испанию, ОАЭ и другие — заказ оформляет менеджер: оставьте заявку с корзиной при оформлении, менеджер свяжется с вами и предложит способ оплаты и доставки.',
        'Оплата на сайте: карта российского банка или СБП — в рублях; Visa или Mastercard иностранного банка — в валюте, предложенной при оформлении (карты всех стран, кроме России, США и Украины). Нет подходящей карты — оформите заказ через менеджера.{free}',
      ],
      free: 'Доставка бесплатная, если сумма товаров с учётом скидки — от {sum}.',
      methodsTitle: 'Чем и куда',
      methodsCols: { name: 'Перевозчик', zone: 'Куда', time: 'Срок', cost: 'Стоимость' },
      methods: [
        {
          name: 'СДЭК — курьером',
          zone: 'Россия, Беларусь, Казахстан, Армения, Кыргызстан',
          time: 'Зависит от города',
          cost: 'На оформлении, по городу',
        },
        {
          name: 'СДЭК — до пункта выдачи',
          zone: 'Россия, Беларусь, Казахстан, Армения, Кыргызстан',
          time: 'Зависит от города',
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
        'Условия возврата нераспечатанного товара уточните у менеджера.',
      ],
      write: 'Написать о возврате',
      subject: 'Возврат по заказу {number}',
      mailBody: 'Номер заказа: {number}\nТовар:\nЧто случилось:\n\nФотографии товара и упаковки приложите к письму.',
      noMail: 'Почтовая программа не открылась? Напишите на этот адрес из любой почты — адрес и готовое письмо можно скопировать.',
      copyAddress: 'Скопировать адрес',
      copyLetter: 'Скопировать письмо',
      copied: 'Скопировано',
      copyFailed: 'Скопировать не получилось — выделите адрес и скопируйте его вручную.',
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
    cardOffline: 'Этот товар сейчас не загрузился',
    cardOfflineHint: 'Обновите страницу через минуту — или загляните в каталог.',
  },
  product: {
    add: 'В корзину',
    added: 'В корзине',
    unavailable: 'Нет в наличии',
    ask: 'Написать менеджеру',
    askNote: 'Этого варианта сейчас нет в наличии. Напишите менеджеру — подскажет, когда он появится, или подберёт замену.',
    askSubject: 'Нет в наличии: {item}',
    description: 'Описание',
    specs: 'Характеристики',
    delivery: 'Доставка',
    care: 'Уход',
    related: 'С этим берут',
    gallery: 'Галерея',
    zoom: 'Открыть во весь экран',
    prev: 'Предыдущий кадр',
    next: 'Следующий кадр',
    variant: 'Вариант',
    sku: 'Артикул',
    rubPrice: 'Оплата в рублях: {sum}',
    rubList: 'Цена в рублях: {sum}',
    rateNote: { cbr: 'По курсу ЦБ', manual: 'По курсу магазина', rough: 'Ориентировочно' },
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
    promoFreeLater: 'Бесплатная доставка по этому промокоду применится после выбора города.',
    promoFreePending: 'Бесплатная доставка по этому промокоду применится, когда доставка будет посчитана.',
    promoFreeAnyway: 'Доставка к этому заказу и так бесплатна.',
    promoNoEffect: 'Промокод к этим товарам не действует.',
    promoOne: 'На заказ действует один промокод, они не складываются. Сейчас применён {code}.',
    promoSwap: 'Применить {code} вместо него',
    promoKeep: 'Оставить {code}',
    subtotal: 'Товары',
    shipping: 'Доставка',
    shippingFree: 'Бесплатно',
    shippingLater: 'Рассчитаем при оформлении',
    total: 'Итого',
    totalNoShipping: 'Итого без доставки',
    checkout: 'Оформить заказ',
    country: 'Страна',
    shippingManual: 'Через менеджера',
    pricePending: 'Цена одного из товаров пока не указана — итог здесь не считается. Цену и доставку посчитает магазин при оформлении.',
    partial:
      'Часть товаров корзины сейчас не загрузилась — они сохранены. Обновите страницу через минуту, уберите их или оформите заказ без них.',
    refresh: 'Обновить страницу',
    refreshIn: 'Обновить можно через {n} с',
    unread: 'Не загрузилось',
    unreadOnly: 'Часть товаров не загрузилась — они сохранены. Обновите страницу через минуту или уберите их.',
    partialTotal: 'Сумма — без незагрузившихся товаров.',
  },
  checkout: {
    title: 'Оформление заказа',
    lead: 'Цены, скидку и доставку подтверждает магазин — в итоге стоит уже проверенная сумма.',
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
    cityEmpty: 'Такого города у СДЭК нет — введите ближайший к вам город',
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
    payHow: 'Как будете платить',
    payOptions: {
      card: 'Карта российского банка — в рублях',
      sbp: 'СБП — в рублях',
      USD: 'Visa или Mastercard иностранного банка — в долларах',
      EUR: 'Visa или Mastercard иностранного банка — в евро',
      other: 'Visa или Mastercard иностранного банка — {cur}',
      foreignNote:
        'Карты всех стран, кроме России, США и Украины. Российская Visa или Mastercard — выберите карту российского банка. Карта США или Украины — напишите менеджеру.',
      minNote: 'Оплата от {min}.',
      below: 'Недоступно: оплата от {min}, а заказ на {sum}. Выберите другой способ, добавьте товары или напишите менеджеру.',
      sbpForm: 'На странице банка выберите СБП.',
      testNote: 'Тестовый режим: деньги не спишутся, настоящая оплата этим способом пока не принимается.',
      moved: 'Выбранный способ сейчас недоступен — отмечен другой.',
    },
    rate: { cbr: 'по курсу ЦБ на {date}: {unit} = {rate}', manual: 'по курсу магазина: {unit} = {rate}' },
    payOptionsNote:
      'Спишется названная сумма — в валюте выбранного варианта; цены на сайте в другой валюте — справочные. Платёжные данные остаются у платёжного сервиса и вашего банка — магазин их не получает.',
    submitPay: 'Перейти к оплате',
    summary: 'Ваш заказ',
    gift: 'Подарок',
    recalc: 'Считаем…',
    deliveryWait: 'Рассчитаем после выбора города из списка',
    deliveryUnknown: 'Доставку по этому адресу рассчитать не удалось. Выберите другой способ или напишите нам.',
    deliveryTooBig: 'Заказ слишком большой для одной посылки СДЭК. Уменьшите количество или оформите заказ через менеджера.',
    calcDelivery: 'Считаем доставку…',
    currencyNote:
      'Банк спишет рубли. Сумма в {cur} — справочная: рубли в вашу валюту пересчитает ваш банк, по своему курсу.',
    managerNote: 'Стоимость и способ оплаты согласует менеджер.',
    approx: '{sum} по курсу магазина',
    approxCbr: '{sum} по курсу ЦБ',
    approxRough: '{sum} — ориентировочно',
    toPay: 'К оплате',
    submit: 'Подтвердить заказ',
    sending: 'Отправляем…',
    agree: 'Подтверждая заказ, вы соглашаетесь с условиями доставки и возврата и на обработку персональных данных.',
    badName: 'Напишите имя — хотя бы два символа',
    badEmail: 'Проверьте адрес: в нём должны быть собака и точка',
    badEmailLatin: 'Укажите почту латиницей: адрес на кириллице магазин не примет.',
    badPhone: 'Нужно от 10 до 15 цифр, с кодом страны',
    badCity: 'Выберите город из списка',
    badAddress: 'Укажите улицу и дом',
    badPvz: 'Выберите пункт выдачи',
    errStock: 'Пока вы оформляли, часть позиций разобрали. Вернитесь в корзину и уменьшите количество.',
    errInvalid: 'Магазин не принял заказ. Проверьте контакты и адрес или напишите нам — поможем оформить.',
    errUnavailable: 'Этих позиций больше нет в продаже',
    errNetwork: 'Магазин не ответил. Попробуйте ещё раз — повторная отправка не создаст второй заказ.',
    errRetryItems: 'Магазин не подтвердил: {items}. Попробуйте через минуту — повторная отправка не создаст второй заказ.',
    errQuote: 'Магазин не ответил — суммы не посчитаны.',
    errQuoteItems: 'Магазин не подтвердил: {items} — суммы не посчитаны. Попробуйте через минуту или уберите эти позиции в корзине.',
    errRate: 'Слишком много запросов — повторите через {wait}.',
    wait: { sec: '{n} с', min: '{n} мин' },
    errCountry: 'Доставку в эту страну пока оформляем через менеджера — напишите нам.',
    errNothingToPay: 'Сумма заказа — 0, онлайн платить нечего. Напишите нам — оформим заказ вручную.',
    errPaymentsOff: 'Онлайн-оплата сейчас недоступна. Напишите нам — оформим заказ вручную.',
    errPromo: 'Промокод не подходит к этому заказу. Уберите его или проверьте условия акции.',
    errOff: 'Оформление заказа пока не подключено. Напишите нам — соберём заказ вручную.',
    errStockItems: 'Нет в наличии: {items}. Уберите позицию или уменьшите количество в корзине.',
    stockLeft: '(осталось {n} шт.)',
    errGoneItems: 'Сняты с продажи: {items}. Уберите их в корзине — остальное можно оформить.',
    partialSend: 'Часть товаров не загрузилась — в заказ они не войдут и останутся в корзине. Итог — без них.',
    sendWithout: 'Оформить без них',
    unreadRow: 'Не загрузилось — в заказ не войдёт',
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
    promoManager: 'Промокод передадим менеджеру вместе с заявкой.',
    promoPending: 'Промокод в поле изменён — нажмите «Применить».',
    recent: {
      title: 'Ваш заказ {number} оформлен',
      note: 'Если оплата не прошла, оплатить его можно на странице заказа — там же его статус.',
      open: 'Перейти к заказу',
      more: 'Ещё заказы за сутки:',
    },
    manual: {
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
      note: 'Заказ сохранён в этом браузере: с этого устройства он откроется из «Моих заказов».',
      noKey:
        'Похоже, этот заказ оформляли в другом браузере или на другом устройстве, поэтому статус оплаты здесь не виден. Откройте заказ по ссылке из письма о заказе: там статус и оплата, с любого устройства. Письма нет — свяжитесь с магазином и назовите номер заказа.',
      noNumberTitle: 'Номер заказа не указан',
      noKeyTitle: 'Статус заказа здесь не виден',
      noNumber:
        'В ссылке нет номера заказа, поэтому показать его здесь нельзя. Заказы этого браузера — в «Моих заказах», а ссылка на заказ — в письме о нём.',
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
      paidIn: 'Оплачено: {sum} ({rub})',
      dueIn: 'К оплате: {sum} ({rub})',
      placed: 'Оформлен',
      loading: 'Загружаем заказ…',
      notFound:
        'Заказ по этой ссылке не найден. Проверьте номер заказа или свяжитесь с магазином — назовите номер, и вам помогут.',
      noToken:
        'Этот заказ оформляли в другом браузере или на другом устройстве, поэтому здесь он не открывается. Откройте его по ссылке из письма о заказе: она работает на любом устройстве. Письма нет (проверьте и «Спам») — свяжитесь с магазином и назовите номер заказа.',
      retry: 'Попробовать ещё раз',
      changed:
        'Заказ уже был создан с прежними данными — последние изменения не учтены. Если заказ нужно поправить, свяжитесь с магазином.',
      repeatCheck: 'Заказ уже создан — проверьте состав и адрес ниже. Если что-то не так, свяжитесь с магазином.',
      refundDue: 'Ожидает возврата',
      refunded: 'Возвращено',
      kept: 'Учтена в новом заказе',
      review: 'На проверке',
      method: 'Способ доставки',
      methods: {
        courier: 'Курьер СДЭК',
        pvz: 'Пункт выдачи СДЭК',
        postamat: 'Постамат СДЭК',
        pickup: 'Самовывоз',
        arranged: 'По договорённости с менеджером',
      },
      deliveryReturned: 'Посылка возвращается в магазин. Свяжитесь с магазином — подскажем, что делать дальше.',
      deliveryCancelled: 'Отправка этого заказа отменена. Если магазин ещё не связался с вами — напишите ему.',
      deliveryCancelledUnpaid: 'Магазин отменил отправку этого заказа, оплаты по нему не было. Напишите менеджеру по контактам ниже: без ответа заказ может отмениться автоматически.',
      errLoad: 'Заказ не загрузился: магазин не ответил. Попробуйте ещё раз — или свяжитесь с магазином и назовите номер заказа.',
      arrangedTrackNote: 'Доставку этого заказа ведёт менеджер, номер для отслеживания — выше. Вопросы — по контактам ниже.',
      arrangedDoneNote: 'Доставку этого заказа организовал менеджер. Вопросы — по контактам ниже.',
      arrangedNote:
        'Доставку этого заказа менеджер согласует с вами — способ, срок и номер для отслеживания он сообщит сам. Вопросы — по контактам ниже.',
      pointCode: 'пункт выдачи СДЭК, код {code}',
      address: 'Адрес доставки',
      point: 'Пункт выдачи',
      trackSoon: 'Номер появится, когда служба доставки его присвоит.',
      trackOpen: 'Отследить на сайте СДЭК',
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
        'Банк ещё не прислал подтверждение. Если деньги списались, не платите повторно — статус обновится сам; загляните сюда через пару минут.',
      failed: 'Оплата не прошла. Заказ сохранён — попробуйте ещё раз.',
      unpaid: 'Заказ ждёт оплаты.',
      returned: 'Заказ ждёт оплаты. Если вы уже оплатили — не платите повторно: статус обновится сам.',
      notOpened: 'Не удалось открыть оплату. Заказ сохранён — попробуйте ещё раз.',
      stale:
        'Заказ ждёт оплаты: подтверждения от банка пока нет. Если деньги уже списались — не платите повторно: проверьте статус ещё раз или напишите нам, заказ сохранён.',
      check: 'Проверить статус',
      help: 'Не получается оплатить? Напишите менеджеру',
      unavailable: 'Онлайн-оплата сейчас недоступна, заказ сохранён — магазин свяжется с вами.',
      method: 'Способ оплаты',
      cancelled: 'Заказ отменён: оплата не поступила.',
      cancelledNote: 'Резерв товаров снят. Позиции можно вернуть в корзину и оформить заказ заново.',
      cancelledRefund:
        'Заказ отменён. Деньги вернём тем же способом, которым вы платили, — обычно в течение нескольких дней; если не пришли — свяжитесь с магазином.',
      cancelledRefunded: 'Заказ отменён, деньги возвращены.',
      cancelledPlain: 'Заказ отменён.',
      returnRefund:
        'Заказ возвращён. Деньги вернём тем же способом, которым вы платили, — обычно в течение нескольких дней; если не пришли — свяжитесь с магазином.',
      returnRefunded: 'Заказ возвращён, деньги возвращены.',
      cancelledShop: 'Заказ отменён магазином. Если вы не знаете почему или заказ ещё нужен — свяжитесь с магазином.',
      lateRefund:
        'Заказ был отменён, а оплата пришла уже после отмены. Деньги вернём тем же способом, которым вы платили, — повторно не платите. Если заказ ещё нужен или деньги не вернулись за несколько дней — свяжитесь с магазином.',
      lateRefunded:
        'Заказ был отменён, а оплата пришла после отмены — деньги вам вернули. Позиции можно вернуть в корзину и оформить заказ заново.',
      lateKept:
        'Оплата пришла после отмены заказа, и магазин учёл её в новом заказе — повторно платить не нужно. Магазин свяжется с вами; вопросы — по контактам ниже.',
      review:
        'Оплата пришла и проверяется магазином — повторно платить не нужно. Магазин свяжется с вами; если вопрос не решится в течение дня — свяжитесь с магазином.',
      reorder: 'Оформить заново',
      errReview:
        'Оплата по заказу проверяется — не платите повторно. Если вопрос не решится в течение дня, свяжитесь с магазином.',
      errConflict: 'Заказ уже оплачен или оплата идёт прямо сейчас. Обновите страницу через минуту.',
      errProgress:
        'Оплата по этому заказу уже идёт — не платите повторно. Статус на этой странице обновится, как только банк её подтвердит.',
      errPay: 'Не удалось открыть оплату. Попробуйте ещё раз или напишите нам — заказ сохранён.',
      errMethod: 'Этим способом оплату открыть не удалось. Выберите другой или напишите нам — заказ сохранён.',
      errOption: 'Этот способ оплаты сейчас недоступен. Выберите другой или напишите нам — заказ сохранён.',
      errBelowMin: 'Этот способ недоступен: оплата от {min}, а заказ на {sum}. Выберите другой или напишите нам — заказ сохранён.',
      replaceLive: 'Прежней ссылкой оплатить не вышло — выбрать другой способ',
      replaceNote: 'Выберите другой способ. Прежней ссылкой больше не платите: если пройдут обе оплаты, лишнюю вернём вручную.',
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
    manager: 'Заказ в эту страну оформляет менеджер: он предложит способ оплаты и доставки.',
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
    privacy: 'Конфиденциальность',
    rights: 'Все права защищены',
    social: 'Соцсети',
    toTop: 'Наверх',
    subscribeTitle: 'Письма о новом',
    subscribeNote: 'Новые линейки и поступления. Не чаще раза в месяц.',
    subscribeCta: 'Подписаться',
    subscribeOk: 'Готово, адрес подписан.',
    subscribeOff: 'Рассылка ещё не подключена.',
    subscribeBad: 'Проверьте адрес: похоже, в нём опечатка.',
    subscribeAlready: 'Этот адрес уже подписан.',
    subscribeRate: 'Слишком много попыток — повторите через {wait}.',
    subscribeFail: 'Не получилось отправить. Попробуйте ещё раз позже.',
  },
  account: {
    title: 'Мои заказы',
    lead: 'Заказы, оформленные в этом браузере. Статус, оплата и доставка — на странице заказа.',
    mail: 'Заказ с другого устройства или из другого браузера здесь не виден — его можно открыть по ссылке из письма о заказе.',
    placed: 'Оформлен {date}',
    open: 'Открыть заказ',
    empty: 'В этом браузере заказов пока нет.',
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
    searchHintShort: 'Name, length',
    cart: 'Cart',
    favorites: 'Saved',
    menu: 'Menu',
    close: 'Close',
    account: 'My orders',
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
      { name: 'NATURAL', effect: 'Soft, barely there', spec: '8–11 mm · 10D' },
      { name: 'WISPY', effect: 'Airy, with gaps', spec: '8–14 mm mix' },
      { name: 'CAT EYE', effect: 'Longer to the temple', spec: '14 mm' },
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
    baNote: 'Two frames of one eye.',
    baBefore: 'Before',
    baAfter: 'After',
    collectionsTitle: 'Collections',
    collectionsNote: 'Each in its own box.',
    reviewsTitle: 'Reviews',
    reviews: [],
    stepsTitle: 'How to apply',
    steps: [
      { title: 'Pick the size', body: 'Short in the inner corner, long in the outer.' },
      { title: 'Apply', body: 'A drop on the base, the cluster under your own lash.' },
      { title: 'Set', body: 'Press with tweezers and let it take.' },
    ],
    trustTitle: 'Quality',
    trustNote: 'What is confirmed.',
    trust: [
      { title: 'Colour', body: 'Carbon black' },
      { title: 'Base', body: 'Flat' },
      { title: 'Material', body: 'Synthetic silk' },
      { title: 'Made in', body: 'China' },
      { title: 'In the box', body: 'Lashes. Glue sold separately' },
    ],
    finalTitle: 'Your eyes.\nYour look.',
    finalCta: 'Choose your lashes',
    finderTitle: 'Or pick it exactly',
    finderExact: 'Pick by length and curl',
    finderLength: 'Pick by length',
    finderCurl: 'Pick by curl',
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
      seller: 'Seller',
    },
    delivery: {
      title: 'Shipping & payment',
      lead: 'CDEK to Russia, Belarus, Kazakhstan, Armenia and Kyrgyzstan. For other countries our manager arranges the order — write to us.',
      body: [
        'CDEK delivers by courier to your door or to a pickup point. CDEK delivery time depends on the city. The cost is shown at checkout once you pick the city from the list, and we confirm the delivery date after you order.',
        'For other countries — Uzbekistan, Azerbaijan, Tajikistan, Türkiye, Spain, the UAE and the rest — our manager arranges the order: leave a request with your cart at checkout, and our manager will contact you and suggest how to pay and ship.',
        'Payment on the website: a Russian bank card or SBP — in roubles; Visa or Mastercard from a foreign bank — in the currency offered at checkout (cards from all countries except Russia, the USA and Ukraine). No suitable card — order through our manager.{free}',
      ],
      free: 'Shipping is free when the items total, after any discount, is {sum} or more.',
      methodsTitle: 'What goes where',
      methodsCols: { name: 'Carrier', zone: 'Where', time: 'Time', cost: 'Cost' },
      methods: [
        {
          name: 'CDEK — courier',
          zone: 'Russia, Belarus, Kazakhstan, Armenia, Kyrgyzstan',
          time: 'Depends on the city',
          cost: 'At checkout, from the city',
        },
        {
          name: 'CDEK — pickup point',
          zone: 'Russia, Belarus, Kazakhstan, Armenia, Kyrgyzstan',
          time: 'Depends on the city',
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
        'For returns of unopened goods, please check the terms with our manager.',
      ],
      write: 'Email us about a return',
      subject: 'Return for order {number}',
      mailBody: 'Order number: {number}\nItem:\nWhat happened:\n\nPlease attach photos of the item and its packaging.',
      noMail: 'Mail app did not open? Write to this address from any mailbox — you can copy the address and a ready email.',
      copyAddress: 'Copy address',
      copyLetter: 'Copy email text',
      copied: 'Copied',
      copyFailed: 'Could not copy — select the address and copy it by hand.',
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
    cardOffline: 'This product did not load just now',
    cardOfflineHint: 'Please refresh the page in a minute — or browse the catalogue.',
  },
  product: {
    add: 'Add to cart',
    added: 'In cart',
    unavailable: 'Sold out',
    ask: 'Message the manager',
    askNote: 'This option is out of stock right now. Message our manager — they will tell you when it is back or suggest an alternative.',
    askSubject: 'Out of stock: {item}',
    description: 'Description',
    specs: 'Details',
    delivery: 'Shipping',
    care: 'Care',
    related: 'Goes with',
    gallery: 'Gallery',
    zoom: 'Open full screen',
    prev: 'Previous image',
    next: 'Next image',
    variant: 'Option',
    sku: 'SKU',
    rubPrice: 'Charged in roubles: {sum}',
    rubList: 'Price in roubles: {sum}',
    rateNote: { cbr: 'At the Bank of Russia rate', manual: 'At the shop’s rate', rough: 'Approximate' },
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
    promoFreeLater: 'Free delivery with this code will apply once you choose the city.',
    promoFreePending: 'Free delivery with this code will apply once delivery is calculated.',
    promoFreeAnyway: 'Delivery on this order is already free.',
    promoNoEffect: 'This promo code does not apply to these items.',
    promoOne: 'Only one promo code applies to an order — codes do not add up. {code} is applied now.',
    promoSwap: 'Use {code} instead',
    promoKeep: 'Keep {code}',
    subtotal: 'Items',
    shipping: 'Shipping',
    shippingFree: 'Free',
    shippingLater: 'Calculated at checkout',
    total: 'Total',
    totalNoShipping: 'Total before shipping',
    checkout: 'Checkout',
    country: 'Country',
    shippingManual: 'Via our manager',
    pricePending: 'The price of one of the items is not set yet, so the total is not shown here. The shop calculates price and shipping at checkout.',
    partial:
      'Some items in your cart did not load just now — they are saved. Refresh the page in a minute, remove them, or place the order without them.',
    refresh: 'Refresh the page',
    refreshIn: 'You can refresh in {n} s',
    unread: 'Did not load',
    unreadOnly: 'Some items did not load — they are saved. Refresh the page in a minute or remove them.',
    partialTotal: 'The total does not include the items that did not load.',
  },
  checkout: {
    title: 'Checkout',
    lead: 'Prices, discounts and shipping are confirmed by the shop — the total below is the confirmed amount.',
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
    cityEmpty: 'CDEK has no such city — enter the city nearest to you',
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
    payHow: 'How you’ll pay',
    payOptions: {
      card: 'Russian bank card — in roubles',
      sbp: 'SBP (Russia’s Faster Payments) — in roubles',
      USD: 'Visa or Mastercard from a foreign bank — in US dollars',
      EUR: 'Visa or Mastercard from a foreign bank — in euros',
      other: 'Visa or Mastercard from a foreign bank — {cur}',
      foreignNote:
        'Cards from all countries except Russia, the USA and Ukraine. Russian Visa or Mastercard: choose the Russian bank card option. US or Ukrainian card: message our manager.',
      minNote: 'Minimum payment {min}.',
      below: 'Not available: the minimum is {min} and your order is {sum}. Choose another method, add items or message our manager.',
      sbpForm: 'Choose SBP on the bank’s page.',
      testNote: 'Test mode: no money will be charged, real payments by this method are not accepted yet.',
      moved: 'The method you chose is not available now — another one is selected.',
    },
    rate: { cbr: 'at the Bank of Russia rate of {date}: {unit} = {rate}', manual: 'at the shop’s rate: {unit} = {rate}' },
    payOptionsNote:
      'You are charged exactly the amount shown, in the currency of the option you choose; prices on the site in another currency are for reference. Your payment details stay with the payment provider and your bank — the shop never receives them.',
    submitPay: 'Proceed to payment',
    summary: 'Your order',
    gift: 'Gift',
    recalc: 'Calculating…',
    deliveryWait: 'Calculated once you pick the city from the list',
    deliveryUnknown: 'Shipping to this address could not be calculated. Pick another method or write to us.',
    deliveryTooBig: 'This order is too large for a single CDEK parcel. Lower the quantity or order through our manager.',
    calcDelivery: 'Calculating shipping…',
    currencyNote:
      'Your bank will charge roubles. The {cur} amount is for reference only: your bank converts the roubles into your currency at its own rate.',
    managerNote: 'Our manager will confirm the total and how to pay.',
    approx: '{sum} at the shop’s rate',
    approxCbr: '{sum} at the Bank of Russia rate',
    approxRough: '{sum}, approximate',
    toPay: 'To pay',
    submit: 'Place the order',
    sending: 'Sending…',
    agree: 'By placing the order you accept the delivery and returns terms and the processing of your personal data.',
    badName: 'Please write your name — at least two characters',
    badEmail: 'Check the address: it needs an @ and a dot',
    badEmailLatin: 'Please enter the email in Latin letters: the shop cannot accept an address in Cyrillic.',
    badPhone: 'Use 10 to 15 digits, with the country code',
    badCity: 'Pick the city from the list',
    badAddress: 'Add the street and building',
    badPvz: 'Choose the pickup point',
    errStock: 'Some items sold out while you were checking out. Go back to the cart and lower the quantity.',
    errInvalid: 'The shop did not accept the order. Check your contact details and address, or write to us and we will help.',
    errUnavailable: 'These items are no longer on sale',
    errNetwork: 'The shop did not answer. Try again — a second attempt will not create a second order.',
    errRetryItems: 'The shop did not confirm: {items}. Try again in a minute — a second attempt will not create a second order.',
    errQuote: 'The shop did not answer, so the totals are not calculated.',
    errQuoteItems: 'The shop did not confirm: {items}, so the totals are not calculated. Try again in a minute or remove these items in the cart.',
    errRate: 'Too many requests — try again in {wait}.',
    wait: { sec: '{n} s', min: '{n} min' },
    errCountry: 'Orders to this country go through our manager for now — please write to us.',
    errNothingToPay: 'The order total is zero, so there is nothing to pay online. Write to us and we will place the order by hand.',
    errPaymentsOff: 'Online payment is not available right now. Write to us and we will place the order by hand.',
    errPromo: 'The promo code does not apply to this order. Remove it or check the terms of the offer.',
    errOff: 'Checkout is not connected yet. Write to us and we will put the order together by hand.',
    errStockItems: 'Out of stock: {items}. Remove the item or lower the quantity in the cart.',
    stockLeft: '(only {n} left)',
    errGoneItems: 'No longer on sale: {items}. Remove them in the cart — the rest can still be ordered.',
    partialSend: 'Some items did not load — they will not be in the order and will stay in your cart. The total does not include them.',
    sendWithout: 'Place the order without them',
    unreadRow: 'Did not load — will not be in the order',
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
    promoManager: 'We’ll pass this promo code to the manager with your request.',
    promoPending: 'The promo code in the field has changed — press “Apply”.',
    recent: {
      title: 'Your order {number} is placed',
      note: 'If the payment did not go through, you can pay on the order page — its status is there too.',
      open: 'Go to the order',
      more: 'Other orders from the last day:',
    },
    manual: {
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
      note: 'The order is saved in this browser: on this device, open it from “My orders”.',
      noKey:
        'It looks like this order was placed in another browser or on another device, so the payment status is not visible here. Open the order with the link from the order email: the status and payment are there, on any device. No email? Contact the shop and give the order number.',
      noNumberTitle: 'No order number',
      noKeyTitle: 'Order status is not visible here',
      noNumber:
        'The link has no order number, so there is nothing to show here. Orders from this browser are in “My orders”, and the order link is in the order email.',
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
      paidIn: 'Paid: {sum} ({rub})',
      dueIn: 'To pay: {sum} ({rub})',
      placed: 'Placed',
      loading: 'Loading the order…',
      notFound:
        'No order was found for this link. Check the order number or contact the shop — give them the number and they will help.',
      noToken:
        'This order was placed in another browser or on another device, so it does not open here. Open it with the link from the order email: it works on any device. No email (check the spam folder too)? Contact the shop and give the order number.',
      retry: 'Try again',
      changed:
        'The order had already been placed with the earlier details — your latest changes were not applied. If the order needs correcting, please contact the shop.',
      repeatCheck:
        'The order has already been placed — please check the items and address below. If anything is wrong, contact the shop.',
      refundDue: 'Awaiting refund',
      refunded: 'Refunded',
      kept: 'Applied to a new order',
      review: 'Under review',
      method: 'Delivery method',
      methods: {
        courier: 'CDEK courier',
        pvz: 'CDEK pick-up point',
        postamat: 'CDEK parcel locker',
        pickup: 'Pick-up from the shop',
        arranged: 'Arranged with our manager',
      },
      deliveryReturned: 'The parcel is on its way back to the shop. Contact the shop — we’ll tell you what to do next.',
      deliveryCancelled: 'Shipping for this order was cancelled. If the shop hasn’t contacted you yet, message them.',
      deliveryCancelledUnpaid: 'The shop cancelled shipping for this order, and it hasn’t been paid. Message our manager using the contacts below: without a reply, the order may be cancelled automatically.',
      errLoad: 'The order did not load: the shop did not answer. Try again — or contact the shop and give the order number.',
      arrangedTrackNote: 'Our manager is handling delivery of this order; the tracking number is above. Questions — use the contacts below.',
      arrangedDoneNote: 'Our manager organised delivery of this order. Questions — use the contacts below.',
      arrangedNote:
        'Our manager will arrange delivery of this order with you — they will tell you the method, the timing and a tracking number. Questions — use the contacts below.',
      pointCode: 'CDEK pick-up point, code {code}',
      address: 'Delivery address',
      point: 'Pick-up point',
      trackSoon: 'The number will appear once the delivery service assigns it.',
      trackOpen: 'Track on the CDEK website',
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
        'The bank has not confirmed yet. If the money was charged, do not pay again — the status will update by itself; check back in a couple of minutes.',
      failed: 'The payment did not go through. Your order is saved — please try again.',
      unpaid: 'The order is awaiting payment.',
      returned: 'The order is awaiting payment. If you have already paid, do not pay again — the status will update on its own.',
      notOpened: 'We could not open the payment page. Your order is saved — please try again.',
      stale:
        'The order is awaiting payment: the bank has not confirmed anything yet. If the money was already charged, do not pay again — check the status again or write to us, your order is saved.',
      check: 'Check status',
      help: 'Can’t pay? Message our manager',
      unavailable: 'Online payment is not available right now. Your order is saved — the shop will contact you.',
      method: 'Payment method',
      cancelled: 'The order was cancelled: the payment did not arrive.',
      cancelledNote: 'The items are no longer reserved. You can put them back in the cart and place the order again.',
      cancelledRefund:
        'The order was cancelled. We will refund the money the same way you paid — usually within a few days; if it has not arrived, contact the shop.',
      cancelledRefunded: 'The order was cancelled, the money has been refunded.',
      cancelledPlain: 'The order was cancelled.',
      returnRefund:
        'The order was returned. We will refund the money the same way you paid — usually within a few days; if it has not arrived, contact the shop.',
      returnRefunded: 'The order was returned, the money has been refunded.',
      cancelledShop: 'The shop has cancelled this order. If you don’t know why or still need the order, contact the shop.',
      lateRefund:
        'The order was cancelled, and your payment arrived after the cancellation. We will refund it the same way you paid — please do not pay again. If you still need the order or the money has not come back within a few days, contact the shop.',
      lateRefunded:
        'The order was cancelled, and the payment that arrived afterwards has been refunded to you. You can put the items back in the cart and place the order again.',
      lateKept:
        'Your payment arrived after the order was cancelled, and the shop has applied it to a new order — no need to pay again. The shop will contact you; for questions, use the contacts below.',
      review:
        'Your payment has arrived and the shop is checking it — no need to pay again. The shop will contact you; if it is not resolved within a day, contact the shop.',
      reorder: 'Order again',
      errReview:
        'The payment for this order is being checked — do not pay again. If it is not resolved within a day, contact the shop.',
      errConflict: 'The order is already paid or a payment is in progress. Refresh the page in a minute.',
      errProgress:
        'A payment for this order is already in progress — do not pay again. The status on this page will update as soon as the bank confirms it.',
      errPay: 'Could not open the payment. Try again or write to us — your order is saved.',
      errMethod: 'This method could not open the payment. Choose another one or write to us — your order is saved.',
      errOption: 'This payment method is not available right now. Choose another one or write to us — your order is saved.',
      errBelowMin: 'This method is not available: the minimum is {min} and your order is {sum}. Choose another one or write to us — your order is saved.',
      replaceLive: 'Could not pay with the previous link — choose another method',
      replaceNote: 'Choose another method. Do not use the previous link again: if both payments go through, we will refund the extra one manually.',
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
    manager: 'Orders to this country are arranged by our manager: they will suggest how to pay and ship.',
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
    privacy: 'Privacy',
    rights: 'All rights reserved',
    social: 'Social',
    toTop: 'Back to top',
    subscribeTitle: 'News by email',
    subscribeNote: 'New lines and restocks. No more than once a month.',
    subscribeCta: 'Subscribe',
    subscribeOk: 'Done — this address is subscribed.',
    subscribeOff: 'The mailing list is not connected yet.',
    subscribeBad: 'Check the address — it looks like a typo.',
    subscribeAlready: 'This address is already subscribed.',
    subscribeRate: 'Too many attempts — try again in {wait}.',
    subscribeFail: 'Could not send it. Please try again later.',
  },
  account: {
    title: 'My orders',
    lead: 'Orders placed in this browser. Status, payment and delivery are on the order page.',
    mail: 'An order placed on another device or in another browser is not shown here — open it with the link in your order email.',
    placed: 'Placed {date}',
    open: 'Open order',
    empty: 'No orders in this browser yet.',
  },
  promise: {
    shipping: 'CDEK: Russia, Belarus, Kazakhstan, Armenia, Kyrgyzstan',
    worldwide: 'Other countries — through our manager',
    cost: 'Cost is set at checkout',
  },
}

/*
  Арабская витрина говорит с покупательницей в женском роде — везде, от
  главной до оплаты: «اختاري», «حاولي», «راسلينا», у местоимения касра —
  «طلبكِ», «لكِ». Третье лицо о товаре, магазине и заказе — как есть.
  Мужские формы ловит lib/ar-feminine.test.ts (пачка 9б).
*/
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
    searchHintShort: 'الاسم أو الطول',
    cart: 'السلة',
    favorites: 'المفضلة',
    menu: 'القائمة',
    close: 'إغلاق',
    account: 'طلباتي',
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
    looksTitle: 'اعثري على إطلالتكِ',
    looks: [
      { name: 'NATURAL', effect: 'ناعمة وغير ملحوظة', spec: '8–11 مم · 10D' },
      { name: 'WISPY', effect: 'خفيفة بفراغات', spec: 'ميكس 8–14 مم' },
      { name: 'CAT EYE', effect: 'ممتدّة نحو الصدغ', spec: '14 مم' },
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
    baNote: 'صورتان للعين نفسها.',
    baBefore: 'قبل',
    baAfter: 'بعد',
    collectionsTitle: 'المجموعات',
    collectionsNote: 'لكل واحدة علبتها.',
    reviewsTitle: 'التقييمات',
    reviews: [],
    stepsTitle: 'طريقة الوضع',
    steps: [
      { title: 'اختاري المقاس', body: 'القصير للزاوية الداخلية والطويل للخارجية.' },
      { title: 'ضعي', body: 'قطرة على القاعدة، والعنقود تحت رمشكِ.' },
      { title: 'ثبّتي', body: 'اضغطي بالملقط واتركيه يتماسك.' },
    ],
    trustTitle: 'الجودة',
    trustNote: 'ما هو مؤكَّد.',
    trust: [
      { title: 'اللون', body: 'أسود فحمي' },
      { title: 'القاعدة', body: 'مسطّحة' },
      { title: 'الخامة', body: 'حرير صناعي' },
      { title: 'بلد الصنع', body: 'الصين' },
      { title: 'محتويات العلبة', body: 'رموش. اللاصق يُباع منفصلًا' },
    ],
    finalTitle: 'عيناكِ.\nإطلالتكِ.',
    finalCta: 'اختاري رموشكِ',
    finderTitle: 'أو اختاري بدقة',
    finderExact: 'اختيار حسب الطول والانحناء',
    finderLength: 'اختيار حسب الطول',
    finderCurl: 'اختيار حسب الانحناء',
    kitCta: 'تجهيز الطقم',
    kitDone: 'الطقم في السلة',
  },
  info: {
    about: {
      title: 'عن العلامة',
      lead: 'علامة احترافية لرموش العناقيد. أسّستها خبيرة المكياج سفيتلانا ليلاري عام 2021.',
      claim: 'افتحي عينيكِ على العالم.',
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
      seller: 'البائع',
    },
    delivery: {
      title: 'الشحن والدفع',
      lead: 'CDEK إلى روسيا وبيلاروس وكازاخستان وأرمينيا وقيرغيزستان. وإلى بقية الدول يرتّب مدير المتجر الطلب — راسلينا.',
      body: [
        'يوصل CDEK الطلب بمندوب إلى الباب أو إلى نقطة استلام. تختلف مدة توصيل CDEK حسب المدينة. نعرض التكلفة عند إتمام الطلب بعد اختيار المدينة من القائمة، ونؤكّد موعد التسليم بعد الطلب.',
        'وإلى بقية الدول — أوزبكستان وأذربيجان وطاجيكستان وتركيا وإسبانيا والإمارات وغيرها — يرتّب مدير المتجر الطلب: اتركي طلباً مع محتويات سلتكِ عند إتمام الطلب، وسيتواصل معكِ المدير ويقترح عليكِ طريقة الدفع والتوصيل.',
        'الدفع على الموقع: بطاقة صادرة عن بنك روسي أو نظام SBP — بالروبل؛ فيزا أو ماستركارد من بنك أجنبي — بالعملة المعروضة عند إتمام الطلب (بطاقات جميع الدول عدا روسيا والولايات المتحدة وأوكرانيا). إن لم تكن لديكِ بطاقة مناسبة، اطلبي عبر مدير المتجر.{free}',
      ],
      free: 'الشحن مجاني عندما يبلغ مجموع المنتجات بعد الخصم {sum} أو أكثر.',
      methodsTitle: 'ماذا وإلى أين',
      methodsCols: { name: 'الناقل', zone: 'إلى أين', time: 'المدة', cost: 'التكلفة' },
      methods: [
        {
          name: 'CDEK — مندوب',
          zone: 'روسيا وبيلاروس وكازاخستان وأرمينيا وقيرغيزستان',
          time: 'حسب المدينة',
          cost: 'عند إتمام الطلب، حسب المدينة',
        },
        {
          name: 'CDEK — نقطة استلام',
          zone: 'روسيا وبيلاروس وكازاخستان وأرمينيا وقيرغيزستان',
          time: 'حسب المدينة',
          cost: 'عند إتمام الطلب، أقل من المندوب',
        },
        {
          name: 'عبر مدير المتجر',
          zone: 'بقية الدول',
          time: 'يحدّدها المدير',
          cost: 'يحسبها المدير — راسلينا',
        },
      ],
    },
    returns: {
      title: 'الإرجاع',
      lead: 'تحدّد العلامة شروط الإرجاع.',
      body: [
        'الرموش واللاصق والبرايمر من مواد العناية الشخصية: لا تُرجَع العبوة بعد فتحها.',
        'استفسري من مدير المتجر عن شروط إرجاع المنتج غير المفتوح.',
      ],
      write: 'راسلينا بشأن الإرجاع',
      subject: 'إرجاع الطلب {number}',
      mailBody: 'رقم الطلب: {number}\nالمنتج:\nما الذي حدث:\n\nأرفقي بالرسالة صور المنتج والعبوة.',
      noMail: 'لم يُفتح تطبيق البريد؟ راسلينا على هذا العنوان من أي بريد — يمكنكِ نسخ العنوان ورسالة جاهزة.',
      copyAddress: 'نسخ العنوان',
      copyLetter: 'نسخ نص الرسالة',
      copied: 'تم النسخ',
      copyFailed: 'تعذّر النسخ — حدّدي العنوان وانسخيه يدويًا.',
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
    emptyHint: 'أزيلي بعض عوامل التصفية أو غيّري البحث.',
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
    offlineHint: 'لم تُحمَّل المنتجات. حدِّثي الصفحة بعد دقيقة — أو راسلينا إذا تكرر ذلك.',
    cardOffline: 'لم يُحمَّل هذا المنتج الآن',
    cardOfflineHint: 'حدِّثي الصفحة بعد دقيقة — أو تصفّحي الكتالوج.',
  },
  product: {
    add: 'أضيفي إلى السلة',
    added: 'في السلة',
    unavailable: 'نفد',
    ask: 'راسلي المدير',
    askNote: 'هذا الخيار غير متوفر حالياً. راسلي مدير المتجر — سيخبركِ متى يعود أو يقترح بديلاً.',
    askSubject: 'غير متوفر: {item}',
    description: 'الوصف',
    specs: 'التفاصيل',
    delivery: 'الشحن',
    care: 'العناية',
    related: 'يُشترى معه',
    gallery: 'الصور',
    zoom: 'عرض بملء الشاشة',
    prev: 'الصورة السابقة',
    next: 'الصورة التالية',
    variant: 'الخيار',
    sku: 'رقم المنتج',
    rubPrice: 'الدفع بالروبل: {sum}',
    rubList: 'السعر بالروبل: {sum}',
    rateNote: { cbr: 'وفق سعر البنك المركزي الروسي', manual: 'وفق سعر المتجر', rough: 'تقريباً' },
    recent: 'شوهد مؤخراً',
    about: 'عن المنتج',
    usage: 'طريقة الاستخدام',
    usageBody: [
      'وزّعي اللاصق بالتساوي على طول شريط الرموش. استخدمي الملقط لوضع الخصلة على رموشكِ، ابدئي من المنتصف وتحرّكي بهدوء نحو الأطراف — هكذا يبقى التوزيع متساويًا.',
      'انزعي الرموش بلطف حتى لا تتضرّر رموشكِ الطبيعية. ليّني اللاصق أولًا بمزيل المكياج أو بزيت تجميلي.',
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
    lead: 'ما تضعين عليه قلباً يبقى هنا — على هذا الجهاز، دون تسجيل.',
    empty: 'لا شيء بعد',
    emptyHint: 'القلب على بطاقة المنتج يضعه جانباً لكِ.',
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
    promoFreeLater: 'سيُطبَّق التوصيل المجاني بهذا الرمز بعد أن تختاري المدينة.',
    promoFreePending: 'سيُطبَّق التوصيل المجاني بهذا الرمز عندما يُحسب التوصيل.',
    promoFreeAnyway: 'التوصيل لهذا الطلب مجاني أصلًا.',
    promoNoEffect: 'رمز الخصم هذا لا يسري على هذه المنتجات.',
    promoOne: 'يسري على الطلب رمز خصم واحد فقط، ولا تُجمع الرموز. المطبَّق الآن: {code}.',
    promoSwap: 'استخدمي {code} بدلاً منه',
    promoKeep: 'أبقي {code}',
    subtotal: 'المنتجات',
    shipping: 'الشحن',
    shippingFree: 'مجاني',
    shippingLater: 'يُحسب عند إتمام الطلب',
    total: 'الإجمالي',
    totalNoShipping: 'الإجمالي قبل الشحن',
    checkout: 'إتمام الطلب',
    country: 'الدولة',
    shippingManual: 'عبر مدير المتجر',
    pricePending: 'لم يُحدَّد بعد سعر أحد المنتجات، لذا لا يظهر الإجمالي هنا. يحسب المتجر السعر والشحن عند إتمام الطلب.',
    partial: 'لم يُحمَّل بعض منتجات سلتكِ الآن — وهي محفوظة. حدِّثي الصفحة بعد دقيقة، أو احذفيها، أو أتمّي الطلب من دونها.',
    refresh: 'حدِّثي الصفحة',
    refreshIn: 'يمكنكِ التحديث بعد {n} ث',
    unread: 'لم يُحمَّل',
    unreadOnly: 'لم يُحمَّل بعض المنتجات — وهي محفوظة. حدِّثي الصفحة بعد دقيقة أو احذفيها.',
    partialTotal: 'المجموع لا يشمل المنتجات التي لم تُحمَّل.',
  },
  checkout: {
    title: 'إتمام الطلب',
    lead: 'الأسعار والخصم والشحن يؤكّدها المتجر — والإجمالي أدناه هو المبلغ المؤكَّد.',
    back: 'العودة إلى السلة',
    contacts: 'بيانات المستلم',
    name: 'الاسم واللقب',
    email: 'البريد الإلكتروني',
    emailHint: 'به يجد المتجر طلبكِ ويرسل التأكيد.',
    phone: 'الهاتف',
    phoneHint: 'يحتاجه المندوب ونقطة الاستلام.',
    delivery: 'عنوان التسليم',
    courier: 'توصيل للباب',
    pvz: 'نقطة استلام CDEK',
    city: 'المدينة',
    cityHint: 'اكتبي الاسم بالروسية، مثل «{city}»، واختاريه من القائمة.',
    cityEmpty: 'لا توجد هذه المدينة في CDEK — اكتبي أقرب مدينة إليكِ',
    cityLatin: 'اكتبي اسم المدينة بالروسية، مثل «{city}»',
    cityFailed: 'لم تُحمَّل قائمة المدن',
    address: 'الشارع والمبنى والشقة',
    pvzTitle: 'نقطة الاستلام',
    pvzNoCity: 'اختاري المدينة من القائمة أولاً',
    pvzChoose: 'اختاري نقطة استلام',
    pvzEmpty: 'لا توجد نقاط استلام CDEK في هذه المدينة',
    pvzFailed: 'لم تُحمَّل نقاط الاستلام',
    toCourier: 'التوصيل للباب بدلاً من ذلك',
    pvzLoading: 'جارٍ تحميل نقاط الاستلام…',
    pvzSearch: 'ابحثي عن نقطة استلام',
    pvzSearchHint: 'الشارع، المترو، الرمز البريدي',
    pvzFound: 'النتائج: {n}',
    pvzNone: 'لا توجد نقاط مطابقة لبحثكِ',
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
      'بعد التأكيد تُفتح صفحة دفع آمنة. يُخصم المبلغ بالروبل، وتبقى بيانات الدفع لدى مزوّد خدمة الدفع ومصرفكِ ولا يتلقّاها المتجر.',
    paymentNote: 'يُخصم المبلغ بالروبل. تبقى بيانات الدفع لدى مزوّد خدمة الدفع ومصرفكِ ولا يتلقّاها المتجر.',
    paymentNone: 'الدفع الإلكتروني غير متاح الآن',
    paymentNoneNote: 'يمكنكِ إتمام الطلب: سيُحفظ طلبكِ وسيتواصل معكِ المتجر للاتفاق على الدفع.',
    providers: {
      tbank: { title: 'بالبطاقة المصرفية', note: 'الدفع عبر صفحة آمنة لبنك T-Bank' },
      prodamus: {
        title: 'بالبطاقة أو عبر SBP',
        note: 'الدفع عبر خدمة Prodamus: بطاقة صادرة عن بنك روسي أو نظام الدفع السريع الروسي SBP',
      },
    },
    providerOther: { title: 'الدفع الإلكتروني', note: 'الدفع عبر صفحة دفع آمنة' },
    payHow: 'كيف ستدفعين',
    payOptions: {
      card: 'بطاقة صادرة عن بنك روسي — بالروبل',
      sbp: 'نظام SBP الروسي — بالروبل',
      USD: 'فيزا أو ماستركارد من بنك أجنبي — بالدولار الأمريكي',
      EUR: 'فيزا أو ماستركارد من بنك أجنبي — باليورو',
      other: 'فيزا أو ماستركارد من بنك أجنبي — {cur}',
      foreignNote:
        'بطاقات جميع الدول عدا روسيا والولايات المتحدة وأوكرانيا. إن كانت بطاقتكِ فيزا أو ماستركارد روسية فاختاري البطاقة الصادرة عن بنك روسي. وإن كانت من الولايات المتحدة أو أوكرانيا فراسلي المدير.',
      minNote: 'الحد الأدنى للدفع {min}.',
      below: 'غير متاح: الحد الأدنى للدفع {min} وقيمة طلبكِ {sum}. اختاري طريقة أخرى أو أضيفي منتجات أو راسلي المدير.',
      sbpForm: 'اختاري SBP في صفحة البنك.',
      testNote: 'وضع تجريبي: لن تُخصم أي أموال، والدفع الفعلي بهذه الطريقة غير متاح بعد.',
      moved: 'الطريقة التي اخترتِها غير متاحة الآن — تم تحديد طريقة أخرى.',
    },
    rate: { cbr: 'وفق سعر البنك المركزي الروسي بتاريخ {date}: {unit} = {rate}', manual: 'وفق سعر المتجر: {unit} = {rate}' },
    payOptionsNote:
      'يُخصم المبلغ المذكور بالضبط، بعملة الخيار الذي تختارينه؛ والأسعار المعروضة في الموقع بعملة أخرى للاسترشاد فقط. تبقى بيانات الدفع لدى مزوّد خدمة الدفع ومصرفكِ ولا يتلقّاها المتجر.',
    submitPay: 'الانتقال إلى الدفع',
    summary: 'طلبكِ',
    gift: 'هدية',
    recalc: 'جارٍ الحساب…',
    deliveryWait: 'يُحسب بعد اختيار المدينة من القائمة',
    deliveryUnknown: 'تعذّر حساب الشحن إلى هذا العنوان. اختاري طريقة أخرى أو راسلينا.',
    deliveryTooBig: 'الطلب أكبر من أن يُرسل في طرد واحد عبر CDEK. قلّلي الكمية أو اطلبي عبر مدير المتجر.',
    calcDelivery: 'جارٍ حساب الشحن…',
    currencyNote: 'سيخصم مصرفكِ المبلغ بالروبل. المبلغ بـ {cur} للاسترشاد فقط: يحوّل مصرفكِ الروبل إلى عملتكِ وفق سعره.',
    managerNote: 'يتّفق معكِ مدير المتجر على التكلفة وطريقة الدفع.',
    approx: '{sum} وفق سعر المتجر',
    approxCbr: '{sum} وفق سعر البنك المركزي الروسي',
    approxRough: '{sum} تقريباً',
    toPay: 'المبلغ المستحق',
    submit: 'تأكيد الطلب',
    sending: 'جارٍ الإرسال…',
    agree: 'بتأكيد الطلب أنتِ توافقين على شروط التوصيل والإرجاع وعلى معالجة بياناتكِ الشخصية.',
    badName: 'اكتبي الاسم — حرفان على الأقل',
    badEmail: 'تحقّقي من العنوان: يحتاج إلى @ ونقطة',
    badEmailLatin: 'اكتبي البريد الإلكتروني بأحرف لاتينية: لا يقبل المتجر عنوانًا بأحرف غير لاتينية.',
    badPhone: 'اكتبي من 10 إلى 15 رقماً مع مفتاح الدولة',
    badCity: 'اختاري المدينة من القائمة',
    badAddress: 'اذكري الشارع والمبنى',
    badPvz: 'اختاري نقطة الاستلام',
    errStock: 'نفدت بعض المنتجات أثناء إتمامكِ للطلب. ارجعي إلى السلة وقلّلي الكمية.',
    errInvalid: 'لم يقبل المتجر الطلب. تحقّقي من بيانات التواصل والعنوان، أو راسلينا وسنساعدكِ.',
    errUnavailable: 'هذه المنتجات لم تعد معروضة للبيع',
    errNetwork: 'لم يستجب المتجر. حاولي مرة أخرى — الإرسال الثاني لن ينشئ طلباً ثانياً.',
    errRetryItems: 'لم يؤكّد المتجر: {items}. حاولي مرة أخرى بعد دقيقة — الإرسال الثاني لن ينشئ طلباً ثانياً.',
    errQuote: 'لم يستجب المتجر، فلم تُحسب المبالغ.',
    errQuoteItems: 'لم يؤكّد المتجر: {items}، فلم تُحسب المبالغ. حاولي مرة أخرى بعد دقيقة أو احذفي هذه المنتجات من السلة.',
    errRate: 'طلبات كثيرة جداً — حاولي مرة أخرى بعد {wait}.',
    wait: { sec: '{n} ث', min: '{n} د' },
    errCountry: 'نرتّب التوصيل إلى هذه الدولة حالياً عبر مدير المتجر — راسلينا.',
    errNothingToPay: 'مجموع الطلب صفر، فلا يوجد ما يُدفع إلكترونياً. راسلينا وسنُتمّ الطلب يدوياً.',
    errPaymentsOff: 'الدفع الإلكتروني غير متاح الآن. راسلينا وسنُتمّ الطلب يدوياً.',
    errPromo: 'رمز الخصم لا ينطبق على هذا الطلب. احذفيه أو تحقّقي من شروط العرض.',
    errOff: 'إتمام الطلب غير موصول بعد. راسلينا وسنجمع الطلب يدوياً.',
    errStockItems: 'غير متوفر: {items}. احذفي المنتج أو قلّلي الكمية في السلة.',
    stockLeft: '(المتبقي: {n})',
    errGoneItems: 'لم تعد معروضة للبيع: {items}. احذفيها من السلة — ويمكنكِ طلب الباقي.',
    partialSend: 'لم يُحمَّل بعض المنتجات — لن تدخل في الطلب وستبقى في سلتكِ. المجموع لا يشملها.',
    sendWithout: 'أتمّي الطلب من دونها',
    unreadRow: 'لم يُحمَّل — لن يدخل في الطلب',
    promoReasons: {
      not_found: 'لا يوجد رمز خصم كهذا.',
      inactive: 'لا يوجد رمز خصم كهذا، أو أنه غير فعّال الآن.',
      not_started: 'لم يبدأ العرض الخاص بهذا الرمز بعد.',
      expired: 'انتهت صلاحية رمز الخصم.',
      below_min_total: 'مجموع الطلب أقل من الحد الأدنى لهذا الرمز.',
      below_min_qty: 'عدد المنتجات في الطلب أقل مما يتطلّبه هذا الرمز.',
      usage_limit_reached: 'استُنفد حدّ استخدام رمز الخصم.',
      per_customer_limit_reached: 'لقد استخدمتِ هذا الرمز من قبل.',
      invalid_kind: 'رمز الخصم هذا لا ينطبق على الطلب.',
    },
    promoDrop: 'احذفيه ليُنشأ الطلب دون خصم.',
    promoNoGain: 'رمز الخصم صالح، لكنه لا يمنح خصمًا على هذا الطلب.',
    promoManager: 'سننقل رمز الخصم إلى مدير المتجر مع طلبكِ.',
    promoPending: 'تغيّر رمز الخصم في الحقل — اضغطي «تطبيق».',
    recent: {
      title: 'طلبكِ {number} مُسجَّل',
      note: 'إذا لم يتم الدفع فيمكنكِ الدفع من صفحة الطلب — وفيها حالته أيضاً.',
      open: 'الانتقال إلى الطلب',
      more: 'طلبات أخرى خلال اليوم:',
    },
    manual: {
      write: 'راسلي المدير',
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
      lead: 'سنتواصل معكِ لتأكيد المحتويات وموعد التسليم.',
      note: 'الطلب محفوظ في هذا المتصفّح: من هذا الجهاز افتحيه من «طلباتي».',
      noKey:
        'يبدو أن هذا الطلب أُنشئ في متصفّح آخر أو على جهاز آخر، لذا لا تظهر حالة الدفع هنا. افتحي الطلب من الرابط في بريد الطلب: فيه الحالة والدفع، من أي جهاز. إن لم يصلكِ البريد فتواصلي مع المتجر وأخبريه برقم الطلب.',
      noNumberTitle: 'رقم الطلب غير مذكور',
      noKeyTitle: 'حالة الطلب غير ظاهرة هنا',
      noNumber:
        'لا يحتوي الرابط على رقم الطلب، لذا لا يمكن عرضه هنا. طلبات هذا المتصفّح في «طلباتي»، ورابط الطلب في بريده.',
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
      paidIn: 'المدفوع: {sum} ({rub})',
      dueIn: 'المبلغ المستحق: {sum} ({rub})',
      placed: 'تاريخ الطلب',
      loading: 'جارٍ تحميل الطلب…',
      notFound: 'لم يُعثر على طلب بهذا الرابط. تحقّقي من رقم الطلب أو تواصلي مع المتجر — أخبريه بالرقم وسيساعدكِ.',
      noToken:
        'أُنشئ هذا الطلب في متصفّح آخر أو على جهاز آخر، لذا لا يُفتح هنا. افتحيه من الرابط في بريد الطلب: يعمل على أي جهاز. إن لم تجدي البريد (تفقّدي أيضاً مجلد الرسائل غير المرغوب فيها) فتواصلي مع المتجر وأخبريه برقم الطلب.',
      retry: 'إعادة المحاولة',
      changed:
        'كان الطلب قد أُنشئ بالبيانات السابقة — لم تُطبَّق تعديلاتكِ الأخيرة. إذا احتجتِ إلى تصحيح الطلب، تواصلي مع المتجر.',
      repeatCheck: 'الطلب مُنشأ بالفعل — تحقّقي من المنتجات والعنوان أدناه. إذا كان هناك خطأ، تواصلي مع المتجر.',
      refundDue: 'بانتظار الاسترداد',
      refunded: 'تم الاسترداد',
      kept: 'محتسَب في طلب جديد',
      review: 'قيد المراجعة',
      method: 'طريقة التوصيل',
      methods: {
        courier: 'مندوب CDEK',
        pvz: 'نقطة استلام CDEK',
        postamat: 'خزانة استلام CDEK',
        pickup: 'الاستلام من المتجر',
        arranged: 'بالاتفاق مع مدير المتجر',
      },
      deliveryReturned: 'الطرد في طريق عودته إلى المتجر. تواصلي مع المتجر — وسنخبركِ بما يمكنكِ فعله.',
      deliveryCancelled: 'أُلغي شحن هذا الطلب. إن لم يتواصل معكِ المتجر بعد، فراسليه.',
      deliveryCancelledUnpaid: 'ألغى المتجر شحن هذا الطلب ولم يُدفع ثمنه. راسلي المدير عبر جهات الاتصال أدناه: من دون رد قد يُلغى الطلب تلقائياً.',
      errLoad: 'لم يُحمَّل الطلب: لم يستجب المتجر. حاولي مرة أخرى — أو تواصلي مع المتجر واذكري رقم الطلب.',
      arrangedTrackNote: 'يتولّى المدير توصيل هذا الطلب، ورقم التتبّع أعلاه. للأسئلة — استخدمي جهات الاتصال أدناه.',
      arrangedDoneNote: 'نظّم المدير توصيل هذا الطلب. للأسئلة — استخدمي جهات الاتصال أدناه.',
      arrangedNote:
        'سيتّفق معكِ المدير على توصيل هذا الطلب — وسيخبركِ بالطريقة والموعد ورقم التتبّع. للأسئلة — استخدمي جهات الاتصال أدناه.',
      pointCode: 'نقطة استلام CDEK، الرمز {code}',
      address: 'عنوان التوصيل',
      point: 'نقطة الاستلام',
      trackSoon: 'سيظهر الرقم عندما تخصّصه شركة التوصيل.',
      trackOpen: 'تتبّعي الشحنة على موقع CDEK',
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
      pay: 'ادفعي ثمن الطلب',
      paying: 'جارٍ فتح صفحة الدفع…',
      paid: 'تم دفع الطلب. شكرًا لكِ!',
      pending: 'ننتظر تأكيد الدفع من البنك…',
      pendingLong:
        'لم يؤكد البنك بعد. إذا خُصم المبلغ فلا تدفعي مرة أخرى — ستتحدث الحالة تلقائيًا؛ عودي إلى هنا بعد دقيقتين.',
      failed: 'لم يتم الدفع. طلبكِ محفوظ — حاولي مرة أخرى.',
      unpaid: 'الطلب بانتظار الدفع.',
      returned: 'الطلب بانتظار الدفع. إذا كنتِ قد دفعتِ بالفعل فلا تدفعي مرة أخرى — ستتحدّث الحالة تلقائياً.',
      notOpened: 'تعذّر فتح صفحة الدفع. طلبكِ محفوظ — حاولي مرة أخرى.',
      stale:
        'الطلب بانتظار الدفع: لم يصلنا تأكيد من البنك بعد. إذا خُصم المبلغ بالفعل فلا تدفعي مرة أخرى — تحقّقي من الحالة مرة أخرى أو راسلينا، طلبكِ محفوظ.',
      check: 'تحقّقي من الحالة',
      help: 'تعذّر عليكِ الدفع؟ راسلي المدير',
      unavailable: 'الدفع الإلكتروني غير متاح الآن. طلبكِ محفوظ — سيتواصل معكِ المتجر.',
      method: 'طريقة الدفع',
      cancelled: 'أُلغي الطلب: لم يصل الدفع.',
      cancelledNote: 'لم تعد المنتجات محجوزة. يمكنكِ إعادتها إلى السلة وإنشاء الطلب من جديد.',
      cancelledRefund:
        'أُلغي الطلب. سنعيد المبلغ بالطريقة نفسها التي دفعتِ بها — عادةً خلال بضعة أيام؛ وإن لم يصل فتواصلي مع المتجر.',
      cancelledRefunded: 'أُلغي الطلب، وأُعيد المبلغ.',
      cancelledPlain: 'أُلغي الطلب.',
      returnRefund:
        'أُرجع الطلب. سنعيد المبلغ بالطريقة نفسها التي دفعتِ بها — عادةً خلال بضعة أيام؛ وإن لم يصل فتواصلي مع المتجر.',
      returnRefunded: 'أُرجع الطلب، وأُعيد المبلغ.',
      cancelledShop: 'ألغى المتجر الطلب. إذا لم تعرفي السبب أو ما زلتِ تحتاجين إلى الطلب، فتواصلي مع المتجر.',
      lateRefund:
        'أُلغي الطلب، ووصل الدفع بعد الإلغاء. سنعيد المبلغ بالطريقة نفسها التي دفعتِ بها — لا تدفعي مرة أخرى. إذا كنتِ ما زلتِ تحتاجين إلى الطلب أو لم يصل المبلغ خلال بضعة أيام، فتواصلي مع المتجر.',
      lateRefunded:
        'أُلغي الطلب، والدفع الذي وصل بعد الإلغاء أُعيد إليكِ. يمكنكِ إعادة المنتجات إلى السلة وإنشاء الطلب من جديد.',
      lateKept:
        'وصل دفعكِ بعد إلغاء الطلب، واحتسبه المتجر في طلب جديد — لا داعي للدفع مرة أخرى. سيتواصل معكِ المتجر؛ ولأي سؤال استخدمي جهات الاتصال أدناه.',
      review:
        'وصل دفعكِ والمتجر يراجعه — لا داعي للدفع مرة أخرى. سيتواصل معكِ المتجر؛ وإن لم تُحلّ المسألة خلال يوم فتواصلي مع المتجر.',
      reorder: 'اطلبي من جديد',
      errReview:
        'الدفع لهذا الطلب قيد المراجعة — لا تدفعي مرة أخرى. إذا لم تُحلّ المسألة خلال يوم فتواصلي مع المتجر.',
      errConflict: 'الطلب مدفوع بالفعل أو أن الدفع جارٍ الآن. حدّثي الصفحة بعد دقيقة.',
      errProgress:
        'الدفع لهذا الطلب جارٍ بالفعل — لا تدفعي مرة أخرى. ستتحدّث الحالة في هذه الصفحة فور تأكيد البنك.',
      errPay: 'تعذّر فتح صفحة الدفع. حاولي مرة أخرى أو راسلينا — طلبكِ محفوظ.',
      errMethod: 'تعذّر فتح الدفع بهذه الطريقة. اختاري طريقة أخرى أو راسلينا — طلبكِ محفوظ.',
      errOption: 'طريقة الدفع هذه غير متاحة الآن. اختاري طريقة أخرى أو راسلينا — طلبكِ محفوظ.',
      errBelowMin: 'هذه الطريقة غير متاحة: الحد الأدنى للدفع {min} وقيمة طلبكِ {sum}. اختاري طريقة أخرى أو راسلينا — طلبكِ محفوظ.',
      replaceLive: 'تعذّر الدفع بالرابط السابق — اختاري طريقة أخرى',
      replaceNote: 'اختاري طريقة أخرى. لا تستخدمي الرابط السابق مرة أخرى: إن نجحت العمليتان فسنعيد المبلغ الزائد يدويًا.',
      errBusy:
        'قد يكتمل الدفع عبر الرابط السابق. يمكنكِ تغيير طريقة الدفع بعد نحو {min} دقيقة. إذا كنتِ قد دفعتِ بالفعل فلا تدفعي مرة أخرى — ستتحدّث الحالة تلقائياً.',
    },
  },
  search: {
    loading: 'جارٍ البحث…',
    all: 'عرض كل النتائج',
    emptyHint: 'تحقّقي من الإملاء أو جرّبي كلمة أخرى.',
    suggestions: 'الاقتراحات',
  },
  badges: { hit: 'الأكثر مبيعاً', new: 'جديد', sale: 'خصم' },
  region: {
    title: 'منطقة الشحن',
    note: 'تحدّد العملة وطريقة الشحن.',
    manager: 'الطلب إلى هذا البلد يرتّبه مدير المتجر: سيقترح عليكِ طريقة الدفع والتوصيل.',
    confirm: 'تأكيد',
  },
  actions: { quickAdd: 'أضيفي إلى السلة', undo: 'تراجع', removed: 'أُزيل من السلة' },
  footer: {
    lang: 'اللغة',
    currency: 'العملة',
    country: 'الدولة',
    care: 'المساعدة',
    delivery: 'الشحن والدفع',
    payment: 'الدفع',
    returns: 'الإرجاع',
    contacts: 'التواصل',
    privacy: 'الخصوصية',
    rights: 'جميع الحقوق محفوظة',
    social: 'التواصل الاجتماعي',
    toTop: 'إلى الأعلى',
    subscribeTitle: 'رسائل عن الجديد',
    subscribeNote: 'خطوط جديدة ووصول جديد. مرة في الشهر على الأكثر.',
    subscribeCta: 'اشتراك',
    subscribeOk: 'تم، اشترك عنوانكِ في النشرة.',
    subscribeOff: 'القائمة البريدية غير مفعّلة بعد.',
    subscribeBad: 'تحقّقي من العنوان — يبدو أن فيه خطأً.',
    subscribeAlready: 'هذا العنوان مشترك بالفعل.',
    subscribeRate: 'محاولات كثيرة جداً — حاولي مرة أخرى بعد {wait}.',
    subscribeFail: 'تعذّر الإرسال. حاولي مرة أخرى لاحقاً.',
  },
  account: {
    title: 'طلباتي',
    lead: 'الطلبات المُنشأة في هذا المتصفح. الحالة والدفع والتوصيل في صفحة الطلب.',
    mail: 'الطلب المُنشأ من جهاز أو متصفح آخر لا يظهر هنا — يمكن فتحه من الرابط في رسالة الطلب.',
    placed: 'أُنشئ في {date}',
    open: 'فتح الطلب',
    empty: 'لا توجد طلبات في هذا المتصفح بعد.',
  },
  promise: {
    shipping: 'CDEK: روسيا وبيلاروس وكازاخستان وأرمينيا وقيرغيزستان',
    worldwide: 'بقية الدول — عبر مدير المتجر',
    cost: 'التكلفة عند إتمام الطلب',
  },
}

export const CONTENT: Record<Locale, Dict> = { ru, en, ar }
