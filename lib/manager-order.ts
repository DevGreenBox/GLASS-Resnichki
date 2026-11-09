/**
 * Заказ через менеджера — для стран, где на сайте нет онлайн-оплаты и
 * доставки СДЭК (ОАЭ, Европа, Турция, UZ/AZ/TJ, «Другая страна»).
 *
 * Было (Т8, №5): оформление предлагало «Написать менеджеру» — `mailto:` с
 * корзиной, и только; в админке заявки не было, а текст обещал «расскажет,
 * как оплатить» — оплату, которой у магазина для этих стран нет. Решение
 * владельца 05.11: «через менеджера» — заявкой в админку и честным текстом
 * «менеджер свяжется и предложит способ оплаты и доставки», плюс Instagram и
 * WhatsApp из настроек контактов.
 *
 * Здесь всё, что для этого нужно оформлению (форма — components/site/
 * ManagerOrderForm, на оформлении — в стране без онлайн-оплаты и по явному
 * выбору «Нет карты российского банка?» в России и ЕАЭС):
 *
 *   • `MANAGER_ORDER_UI` — тексты формы на трёх языках (ar — в женском роде);
 *   • `managerItems` — строки корзины → состав заявки;
 *   • `parseManagerOrder` — разбор формы теми же правилами, что у админки
 *     (docs/21 §6, `POST /leads`, `kind: "manager_order"`): в браузере — чтобы
 *     подсветить поле до отправки, в ручке — потому что браузеру верить нельзя;
 *   • `sendManagerOrder` — отправка из браузера в ручку витрины
 *     `/api/manager-order` (app/api/manager-order/route.ts); ручка держит
 *     лимит по IP — лимит админки общий на ключ витрины, не на IP;
 *   • `managerReply` — ответ ручки → итог; `managerNotice` — его текст;
 *   • `managerInput` — поля формы и строки корзины → тело для ручки.
 *
 * Страна — код ISO из списка витрины; «Другая страна» (`OTHER_COUNTRY`) —
 * словами покупательницы («Грузия»): админка хранит такую заявку как `OTHER`,
 * а страну пишет в начало комментария (docs/21 §6, ревью 10б М-5).
 *
 * Цены в заявке нет — её назовёт менеджер; заказ и резерв не создаются.
 *
 * Модуль без сети на верхнем уровне и без секретов: его читают и браузер, и ручка.
 */

import { COUNTRIES, OTHER_COUNTRY, type Locale } from './i18n.ts'
import { validEmail, validPhone } from './checkout.ts'
import { waitFor } from './checkout-pay.ts'

/* ─── Тексты ───────────────────────────────────────────────────────────── */

export type ManagerOrderCopy = {
  /** `{country}` — название после предлога: «в ОАЭ», «в другую страну» (`countryTo`). */
  title: string
  lead: string
  /** Поле страны — только у «Другой страны». */
  country: string
  countryHint: string
  name: string
  phone: string
  email: string
  messenger: string
  messengerHint: string
  /** Под тремя полями связи: хотя бы одно. */
  contactRule: string
  comment: string
  commentHint: string
  submit: string
  sending: string
  /** Заявка принята админкой. */
  ok: string
  /** Поле не прошло проверку — подпись под ним. */
  bad: Record<ManagerField, string>
  /** 429 — наш лимит по IP или лимит ключа витрины в админке. `{wait}` — срок словами из `wait`. */
  rate: string
  wait: { sec: string; min: string }
  /** Админка не ответила или отказала — заявка не ушла; ниже — контакты напрямую. */
  fail: string
  /** Приём заявок не подключён (501). Ниже — контакты напрямую. */
  off: string
  /** Над контактами магазина (WhatsApp, Instagram, телефон, почта) — всегда, и до отправки. */
  direct: string
  /**
   * Явный выбор «через менеджера» в стране, где заказ на сайте есть (Россия,
   * ЕАЭС): заголовок и вводный текст без «оплаты в эту страну нет» — она есть,
   * просто покупательнице так удобнее (нет карты российского банка, Т2).
   */
  chosenTitle: string
  chosenLead: string
  /** Под оплатой на оформлении: вопрос и кнопка, которая открывает заявку. */
  offer: string
  offerButton: string
  /** Из заявки — обратно к заказу на сайте (только у явного выбора). */
  back: string
  /** Над контактами после принятой заявки. */
  okDirect: string
  /** Под оплатой, когда рядом уже есть иностранные карты или оплата при получении: без «российского банка» (М-10). */
  offerOther: string
  /**
   * Админка не ответила за время ожидания (504 ручки, М-6): заявка могла
   * записаться. Не «попробуйте ещё раз» — это вторая такая же заявка.
   */
  unsure: string
  /** Та же корзина после перезагрузки: заявка по ней уже принята (М-6). */
  sentBefore: string
  /** Под `sentBefore`: всё же отправить ещё раз (первая могла потеряться). */
  again: string
}

export const MANAGER_ORDER_UI: Record<Locale, ManagerOrderCopy> = {
  ru: {
    title: 'Заказ в {country} — через менеджера',
    lead: 'Онлайн-оплаты и доставки СДЭК в эту страну на сайте пока нет. Оставьте заявку с корзиной — менеджер свяжется с вами и предложит способ оплаты и доставки, стоимость доставки назовёт он же.',
    country: 'Ваша страна',
    countryHint: 'Например, Грузия или Израиль',
    name: 'Имя',
    phone: 'Телефон',
    email: 'Email',
    messenger: 'WhatsApp, Telegram или Instagram',
    messengerHint: 'Номер или ник — как вам удобнее',
    contactRule: 'Укажите хотя бы один способ связи: телефон, почту или мессенджер.',
    comment: 'Город и пожелания',
    commentHint: 'Необязательно. Город, адрес или что важно знать менеджеру.',
    submit: 'Отправить заявку',
    sending: 'Отправляем…',
    ok: 'Заявка принята. Менеджер свяжется с вами и предложит способ оплаты и доставки.',
    bad: {
      country: 'Напишите страну',
      name: 'Напишите имя',
      phone: 'Нужно от 10 до 15 цифр, с кодом страны',
      email: 'Проверьте адрес: латиницей, с собакой и точкой',
      contact: 'Укажите телефон, почту или мессенджер',
      items: 'Корзина пуста — добавьте товары',
    },
    rate: 'Заявок сейчас слишком много — повторите через {wait} или напишите менеджеру напрямую.',
    wait: { sec: '{n} с', min: '{n} мин' },
    fail: 'Заявка не отправилась. Попробуйте ещё раз или напишите менеджеру напрямую:',
    off: 'Приём заявок пока не подключён. Напишите менеджеру напрямую:',
    direct: 'Или напишите менеджеру напрямую:',
    chosenTitle: 'Заказ через менеджера',
    chosenLead: 'Оставьте заявку с корзиной — менеджер свяжется с вами и предложит способ оплаты и доставки, стоимость доставки назовёт он же.',
    offer: 'Нет карты российского банка или удобнее договориться с менеджером?',
    offerButton: 'Оформить через менеджера',
    back: 'Вернуться к оформлению на сайте',
    okDirect: 'Если удобнее, напишите менеджеру сами:',
    offerOther: 'Удобнее договориться об оплате и доставке с менеджером?',
    unsure:
      'Магазин долго отвечал, и мы не знаем, дошла ли заявка. Не отправляйте её сразу ещё раз. Форма осталась заполненной. Если менеджер не свяжется в течение дня, напишите ему напрямую по контактам ниже.',
    sentBefore: 'Заявку с этой корзиной вы уже отправили — менеджер свяжется с вами.',
    again: 'Отправить заявку ещё раз',
  },
  en: {
    title: 'Order to {country} — through our manager',
    lead: 'Online payment and CDEK delivery to this country are not available on the website yet. Leave a request with your cart — our manager will contact you and suggest how to pay and ship, including the delivery cost.',
    country: 'Your country',
    countryHint: 'For example, Georgia or Israel',
    name: 'Name',
    phone: 'Phone',
    email: 'Email',
    messenger: 'WhatsApp, Telegram or Instagram',
    messengerHint: 'Number or handle — whichever suits you',
    contactRule: 'Give at least one way to reach you: phone, email or messenger.',
    comment: 'City and wishes',
    commentHint: 'Optional. City, address or anything the manager should know.',
    submit: 'Send request',
    sending: 'Sending…',
    ok: 'Request received. Our manager will contact you and suggest how to pay and ship.',
    bad: {
      country: 'Enter your country',
      name: 'Enter your name',
      phone: 'Use 10 to 15 digits, with the country code',
      email: 'Check the address: Latin letters, with @ and a dot',
      contact: 'Give a phone, email or messenger',
      items: 'The cart is empty — add some items',
    },
    rate: 'Too many requests right now — try again in {wait} or message our manager directly.',
    wait: { sec: '{n} s', min: '{n} min' },
    fail: 'The request did not go through. Try again or message our manager directly:',
    off: 'Requests are not connected yet. Message our manager directly:',
    direct: 'Or message our manager directly:',
    chosenTitle: 'Order through our manager',
    chosenLead: 'Leave a request with your cart — our manager will contact you and suggest how to pay and ship, including the delivery cost.',
    offer: 'No Russian bank card, or would you rather arrange it with our manager?',
    offerButton: 'Order through our manager',
    back: 'Back to ordering on the website',
    okDirect: 'If you prefer, message our manager yourself:',
    offerOther: 'Would you rather arrange payment and delivery with our manager?',
    unsure:
      'The shop took too long to answer, so we can’t tell whether your request arrived. Please don’t resend it right away. The form stays filled in. If our manager doesn’t contact you within a day, message them directly using the contacts below.',
    sentBefore: 'You have already sent a request with this cart — our manager will contact you.',
    again: 'Send the request again',
  },
  ar: {
    title: 'الطلب إلى {country} — عبر مدير المتجر',
    lead: 'الدفع الإلكتروني والتوصيل عبر CDEK إلى هذا البلد غير متاحين على الموقع بعد. اتركي طلباً مع محتويات سلتكِ — سيتواصل معكِ المدير ويقترح عليكِ طريقة الدفع والتوصيل، وسيخبركِ بتكلفة التوصيل أيضاً.',
    country: 'بلدكِ',
    countryHint: 'مثلاً جورجيا أو إسرائيل',
    name: 'الاسم',
    phone: 'الهاتف',
    email: 'البريد الإلكتروني',
    messenger: 'واتساب أو تيليغرام أو إنستغرام',
    messengerHint: 'الرقم أو اسم الحساب — كما يناسبكِ',
    contactRule: 'اذكري طريقة واحدة على الأقل للتواصل معكِ: الهاتف أو البريد أو تطبيق المراسلة.',
    comment: 'المدينة والملاحظات',
    commentHint: 'اختياري. المدينة أو العنوان أو ما يهمّ المدير معرفته.',
    submit: 'إرسال الطلب',
    sending: 'جارٍ الإرسال…',
    ok: 'تم استلام طلبكِ. سيتواصل معكِ المدير ويقترح عليكِ طريقة الدفع والتوصيل.',
    bad: {
      country: 'اكتبي اسم بلدكِ',
      name: 'اكتبي اسمكِ',
      phone: 'اكتبي من 10 إلى 15 رقماً مع رمز البلد',
      email: 'تحقّقي من العنوان: بأحرف لاتينية، مع @ ونقطة',
      contact: 'اذكري الهاتف أو البريد أو تطبيق المراسلة',
      items: 'السلة فارغة — أضيفي منتجات',
    },
    rate: 'الطلبات كثيرة جداً الآن — حاولي مرة أخرى بعد {wait} أو راسلي المدير مباشرة.',
    wait: { sec: '{n} ث', min: '{n} د' },
    fail: 'لم يُرسَل الطلب. حاولي مرة أخرى أو راسلي المدير مباشرة:',
    off: 'استقبال الطلبات غير مُفعّل بعد. راسلي المدير مباشرة:',
    direct: 'أو راسلي المدير مباشرة:',
    chosenTitle: 'الطلب عبر مدير المتجر',
    chosenLead: 'اتركي طلباً مع محتويات سلتكِ — سيتواصل معكِ المدير ويقترح عليكِ طريقة الدفع والتوصيل، وسيخبركِ بتكلفة التوصيل أيضاً.',
    offer: 'ليست لديكِ بطاقة من بنك روسي، أو تفضّلين الاتفاق مع المدير؟',
    offerButton: 'اطلبي عبر مدير المتجر',
    back: 'العودة إلى الطلب على الموقع',
    okDirect: 'إن كان ذلك أنسب لكِ، راسلي المدير بنفسكِ:',
    offerOther: 'تفضّلين الاتفاق على الدفع والتوصيل مع المدير؟',
    unsure:
      'تأخّر المتجر في الرد، ولا نعرف إن كان طلبكِ قد وصل. لا تعيدي إرساله فوراً. يبقى النموذج ممتلئاً ببياناتكِ. إن لم يتواصل معكِ المدير خلال يوم، راسلي المدير مباشرة عبر جهات الاتصال أدناه.',
    sentBefore: 'لقد أرسلتِ طلباً بهذه السلة من قبل — سيتواصل معكِ المدير.',
    again: 'أرسلي الطلب مرة أخرى',
  },
}

/* ─── Заявка ───────────────────────────────────────────────────────────── */

/** Поле формы, которое не прошло проверку. `contact` — ни одного способа связи. */
export type ManagerField = 'country' | 'name' | 'phone' | 'email' | 'contact' | 'items'
const FIELDS: readonly ManagerField[] = ['country', 'name', 'phone', 'email', 'contact', 'items']

export type ManagerItem = { slug: string; variant?: string | null; name: string; qty: number }

/** Что собирает форма оформления. `countryName` — только у «Другой страны». */
export type ManagerOrderInput = {
  country: string
  countryName?: string
  name: string
  phone?: string
  email?: string
  messenger?: string
  comment?: string
  items: ManagerItem[]
}

/** Тело `POST /leads` админки (docs/21 §6). */
export type ManagerOrderBody = {
  kind: 'manager_order'
  country: string
  name: string
  phone?: string
  email?: string
  messenger?: string
  comment?: string
  items: { slug: string; variant: string | null; name: string; qty: number }[]
}

/** Строка корзины, как её знает оформление: товар, вариант словами, артикул. */
export type ManagerLine = { slug: string; sku: string; name: string; variant: string; qty: number }

/**
 * Строки корзины → состав заявки. Вариант — словами и с артикулом:
 * «11 мм · C (TLM-11C)» — менеджер найдёт его в админке по артикулу, а
 * покупательница узнает по словам. Строки без slug-а (несчитанные) — мимо.
 */
export function managerItems(lines: readonly ManagerLine[]): ManagerItem[] {
  return lines
    .filter((l) => l.slug)
    .map((l) => ({
      slug: l.slug,
      // Слов нет (вместо них артикул) — артикул один раз, а не «SKU (SKU)».
      variant: l.variant && l.variant !== l.sku ? `${l.variant} (${l.sku})` : l.sku || null,
      name: l.name,
      qty: l.qty,
    }))
}

const ONLINE_CODES = new Set(COUNTRIES.map((c) => c.code).filter((c) => c !== OTHER_COUNTRY))

/** Строка без пробелов по краям; `max` — обрезать (необязательные поля). */
const trimmed = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/**
 * Страна словами — буквы, пробел и дефис, 2–56 знаков (так её очищает
 * админка). Прочие знаки — точку, запятую, апостроф, скобки — заменяем
 * пробелом, а не отвергаем (ревью сдачи, М-1): «Côte d’Ivoire», «Израиль,
 * Тель-Авив» и «U.S.A.» — страна написана, и «Напишите страну» было неправдой.
 */
const COUNTRY_NAME = /^[\p{L}][\p{L}\p{M} \-]{1,55}$/u
const countryWords = (v: string): string =>
  v
    .replace(/[^\p{L}\p{M} \-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^-+\s*|\s*-+$/g, '')

/**
 * Разбор формы — теми же правилами, что у админки (docs/21 §6): имя 1–200,
 * хотя бы один из телефона, почты, мессенджера; почта — правилом админки
 * (`validEmail`), телефон — от 10 до 15 цифр, как на оформлении (`validPhone`);
 * мессенджер до 200, комментарий до 5000 (длиннее — обрезается), состав 1–100
 * позиций, количество — целое 1–1000. Первое неверное поле — `field`.
 */
export function parseManagerOrder(raw: unknown): { ok: true; body: ManagerOrderBody } | { ok: false; field: ManagerField } {
  const o = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}

  const code = trimmed(o.country).toUpperCase()
  let country: string
  if (code === OTHER_COUNTRY) {
    const named = countryWords(trimmed(o.countryName))
    if (!COUNTRY_NAME.test(named)) return { ok: false, field: 'country' }
    country = named
  } else if (ONLINE_CODES.has(code)) {
    country = code
  } else {
    return { ok: false, field: 'country' }
  }

  const name = trimmed(o.name)
  if (!name || name.length > 200) return { ok: false, field: 'name' }

  const phone = trimmed(o.phone)
  const email = trimmed(o.email)
  const messenger = trimmed(o.messenger).slice(0, 200)
  if (phone && (phone.length > 40 || !validPhone(phone))) return { ok: false, field: 'phone' }
  if (email && !validEmail(email)) return { ok: false, field: 'email' }
  if (!phone && !email && !messenger) return { ok: false, field: 'contact' }

  const list = Array.isArray(o.items) ? o.items : []
  if (list.length < 1 || list.length > 100) return { ok: false, field: 'items' }
  const items: ManagerOrderBody['items'] = []
  for (const it of list) {
    const i = typeof it === 'object' && it !== null ? (it as Record<string, unknown>) : {}
    const slug = trimmed(i.slug)
    const itemName = trimmed(i.name)
    const qty = i.qty
    if (!slug || slug.length > 200 || !itemName || typeof qty !== 'number' || !Number.isInteger(qty) || qty < 1 || qty > 1000) {
      return { ok: false, field: 'items' }
    }
    const variant = trimmed(i.variant).slice(0, 200)
    items.push({ slug, variant: variant || null, name: itemName.slice(0, 200), qty })
  }

  const comment = trimmed(o.comment).slice(0, 5000)
  return {
    ok: true,
    body: {
      kind: 'manager_order',
      country,
      name,
      ...(phone ? { phone } : {}),
      ...(email ? { email } : {}),
      ...(messenger ? { messenger } : {}),
      ...(comment ? { comment } : {}),
      items,
    },
  }
}

/** Как назвать язык витрины менеджеру. Русский — без пометки: он и так читает по-русски. */
const LANG_FOR_MANAGER: Partial<Record<Locale, string>> = { en: 'английский', ar: 'арабский' }

/**
 * Комментарий заявки: слова покупательницы, а под ними — то, что менеджеру иначе
 * неоткуда узнать: промокод (ревью сдачи, М-3 — в прежнем письме он был) и язык
 * витрины (сквозная проверка, Н-7 — отвечать вслепую). Для менеджера — по-русски.
 */
function managerComment(comment: string | undefined, promo: string | undefined, lang: Locale | undefined): string | undefined {
  const language = lang ? LANG_FOR_MANAGER[lang] : undefined
  const notes = [promo ? `Промокод: ${promo}` : '', language ? `Язык витрины: ${language}` : ''].filter(Boolean).join('\n')
  return [comment, notes].filter(Boolean).join('\n\n') || undefined
}

/**
 * Поля формы оформления → тело для ручки `/api/manager-order`. Пустое и
 * пробелы по краям — мимо; страна словами — только у «Другой страны» (у
 * страны из списка её нет и быть не может). Состав — строки корзины через
 * `managerItems`. Проверку делает `parseManagerOrder` — и в браузере, и в ручке.
 */
export function managerInput(form: {
  country: string
  countryName?: string
  name: string
  phone?: string
  email?: string
  messenger?: string
  comment?: string
  lines: readonly ManagerLine[]
  /** Применённый на оформлении промокод: отдельного поля в заявке нет. */
  promo?: string
  /** Язык витрины: на каком языке покупательница оформляла. */
  lang?: Locale
}): ManagerOrderInput {
  const opt = (v: string | undefined) => {
    const t = (v ?? '').trim()
    return t ? t : undefined
  }
  const countryName = form.country === OTHER_COUNTRY ? opt(form.countryName) : undefined
  const phone = opt(form.phone)
  const email = opt(form.email)
  const messenger = opt(form.messenger)
  const comment = managerComment(opt(form.comment), opt(form.promo), form.lang)
  return {
    country: form.country,
    ...(countryName ? { countryName } : {}),
    name: form.name.trim(),
    ...(phone ? { phone } : {}),
    ...(email ? { email } : {}),
    ...(messenger ? { messenger } : {}),
    ...(comment ? { comment } : {}),
    items: managerItems(form.lines),
  }
}

/**
 * Итог отправки → текст под кнопкой: «заявка принята», подпись неверного
 * поля, «повторите через …», «не подключён», «не отправилась». Отказ без
 * названного поля (422 админки — её текст по-русски) — как «не отправилась»:
 * покупательнице нечего исправить, остаётся написать напрямую.
 */
export function managerNotice(result: ManagerResult, t: ManagerOrderCopy): string {
  if (result.ok) return t.ok
  switch (result.code) {
    case 'invalid':
      return result.field ? t.bad[result.field] : t.fail
    case 'rate':
      return t.rate.replace('{wait}', waitFor(result.wait, t.wait))
    case 'not-configured':
      return t.off
    case 'upstream':
      return t.fail
    case 'unsure':
      return t.unsure
  }
}

/* ─── Принятая заявка помнится (М-6) ───────────────────────────────────── */

/** Ключ в localStorage: какая корзина уже ушла заявкой и когда. */
export const SENT_STORAGE_KEY = 'glass.manager-order.sent'
/** Сутки: дольше заявка «уже отправлена» не считается — менеджер мог не ответить. */
const SENT_FOR_MS = 24 * 3_600_000

/**
 * Подпись корзины для «уже отправлена»: страна и состав (артикул и
 * количество), без порядка строк. Корзина изменилась — это другая заявка.
 */
export function sentKey(country: string, lines: readonly ManagerLine[]): string {
  const items = lines
    .filter((l) => l.slug)
    .map((l) => `${l.slug}|${l.sku}|${l.qty}`)
    .sort()
  return `${country.toUpperCase()}#${items.join(',')}`
}

/** Та же корзина уходила заявкой меньше суток назад? `stored` — строка из localStorage. */
export function sentRecently(stored: string | null, key: string, now: number): boolean {
  if (!stored) return false
  try {
    const v = JSON.parse(stored) as { key?: unknown; at?: unknown }
    return v.key === key && typeof v.at === 'number' && now - v.at >= 0 && now - v.at < SENT_FOR_MS
  } catch {
    return false
  }
}

/* ─── Отправка из браузера ─────────────────────────────────────────────── */

/** Что сказать покупательнице после отправки. `wait` — секунды до повтора (429). */
export type ManagerResult =
  | { ok: true }
  | { ok: false; code: 'invalid'; field?: ManagerField }
  | { ok: false; code: 'rate'; wait: number }
  | { ok: false; code: 'not-configured' | 'upstream' | 'unsure' }

/** Срок по умолчанию, если 429 пришёл без срока. */
const RATE_WAIT_DEFAULT = 60

/**
 * Ответ ручки `/api/manager-order` → итог для формы. 400/422 — «проверьте
 * поле» (поле — если ручка его назвала и оно из формы); 429 — «повторите
 * через …»; 501 — «приём не подключён»; прочее и обрыв сети (`status: 0`) —
 * «не отправилась, напишите напрямую».
 */
export function managerReply(status: number, payload: unknown): ManagerResult {
  if (status >= 200 && status < 300) return { ok: true }
  const p = typeof payload === 'object' && payload !== null ? (payload as Record<string, unknown>) : {}
  if (status === 429) {
    const wait = Math.trunc(Number(p.retryAfter))
    return { ok: false, code: 'rate', wait: wait > 0 ? wait : RATE_WAIT_DEFAULT }
  }
  if (status === 400 || status === 422) {
    const field = FIELDS.find((f) => f === p.field)
    return { ok: false, code: 'invalid', ...(field ? { field } : {}) }
  }
  if (status === 501) return { ok: false, code: 'not-configured' }
  // 504 — админка не ответила за время ожидания: заявка могла записаться (М-6).
  if (status === 504) return { ok: false, code: 'unsure' }
  return { ok: false, code: 'upstream' }
}

/**
 * Отправить заявку из браузера. Сеть упала — `upstream`, а не исключение:
 * форме нечего делать с исключением, кроме «не отправилась».
 */
export async function sendManagerOrder(input: ManagerOrderInput, signal?: AbortSignal): Promise<ManagerResult> {
  try {
    const res = await fetch('/api/manager-order', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
      signal,
    })
    const payload: unknown = await res.json().catch(() => null)
    return managerReply(res.status, payload)
  } catch {
    return managerReply(0, null)
  }
}
