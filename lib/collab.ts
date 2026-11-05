/**
 * Подписи страницы «Сотрудничество».
 *
 * Отдельным модулем, а не в `lib/content.ts`: словарь читают три места —
 * страница, форма (клиентский компонент) и две навигации. Вытащить из общего
 * словаря одну ветку нельзя, он уехал бы в бандл браузера целиком вместе с
 * реквизитами продавца и описаниями двадцати одного товара.
 */

import type { Locale } from '@/lib/i18n'

export type CollabCopy = {
  nav: string
  title: string
  lead: string
  instagram: string
  instagramHint: string
  name: string
  contact: string
  contactHint: string
  message: string
  messageHint: string
  submit: string
  sending: string
  ok: string
  /** Ник не прошёл проверку в браузере — заявка даже не ушла. */
  bad: string
  /** Приём заявок не настроен (501: не задан `COLLAB_URL`). */
  off: string
  /** Слишком много попыток (429). `{wait}` — срок словами из `wait`. */
  rate: string
  /** Единицы срока для `{wait}`: `{n}` — число секунд или минут. */
  wait: { sec: string; min: string }
  /** Админка не ответила или отказала — заявка не ушла, но приём подключён. */
  fail: string
}

export const COLLAB_UI: Record<Locale, CollabCopy> = {
  ru: {
    nav: 'Сотрудничество',
    title: 'Сотрудничество',
    lead: 'Мы открыты к работе с мастерами, блогерами и салонами. Оставьте свой профиль в Instagram — посмотрим и напишем вам, чтобы обсудить формат.',
    instagram: 'Instagram',
    instagramHint: 'Ник без «@» — например, glass.eyelashes',
    name: 'Имя',
    contact: 'Как ещё связаться',
    contactHint: 'Telegram, телефон или почта — по желанию',
    message: 'О себе и предложении',
    messageHint: 'Коротко: кто вы и что предлагаете',
    submit: 'Отправить заявку',
    sending: 'Отправляем…',
    ok: 'Заявка отправлена. Мы напишем вам в Instagram.',
    bad: 'Проверьте ник — только латиница, цифры, точка и подчёркивание.',
    off: 'Приём заявок ещё не подключён. Напишите нам в Instagram напрямую.',
    rate: 'Слишком много попыток — повторите через {wait}.',
    wait: { sec: '{n} с', min: '{n} мин' },
    fail: 'Заявка не отправилась. Попробуйте ещё раз позже или напишите нам в Instagram.',
  },
  en: {
    nav: 'Collaboration',
    title: 'Collaboration',
    lead: 'We work with lash artists, creators and salons. Leave your Instagram — we’ll take a look and reach out to talk it through.',
    instagram: 'Instagram',
    instagramHint: 'Handle without the “@” — e.g. glass.eyelashes',
    name: 'Name',
    contact: 'Another way to reach you',
    contactHint: 'Telegram, phone or email — optional',
    message: 'About you and the idea',
    messageHint: 'In short: who you are and what you propose',
    submit: 'Send request',
    sending: 'Sending…',
    ok: 'Request sent. We’ll message you on Instagram.',
    bad: 'Check the handle — letters, digits, dot and underscore only.',
    off: 'Submissions aren’t connected yet. Message us on Instagram directly.',
    rate: 'Too many attempts — try again in {wait}.',
    wait: { sec: '{n} s', min: '{n} min' },
    fail: 'The request did not go through. Try again later or message us on Instagram.',
  },
  ar: {
    nav: 'التعاون',
    title: 'التعاون',
    lead: 'نعمل مع فنّيات الرموش وصنّاع المحتوى والصالونات. اتركي حسابكِ على إنستغرام — سنطّلع ونتواصل معكِ لمناقشة التفاصيل.',
    instagram: 'إنستغرام',
    instagramHint: 'اسم الحساب بدون «@» — مثل glass.eyelashes',
    name: 'الاسم',
    contact: 'وسيلة تواصل أخرى',
    contactHint: 'تيليغرام أو هاتف أو بريد — اختياري',
    message: 'عن نفسكِ وعن العرض',
    messageHint: 'باختصار: من أنتِ وما الذي تقترحينه',
    submit: 'إرسال الطلب',
    sending: 'جارٍ الإرسال…',
    ok: 'تم إرسال الطلب. سنراسلكِ على إنستغرام.',
    bad: 'تحقّقي من الاسم — أحرف لاتينية وأرقام ونقطة وشرطة سفلية فقط.',
    off: 'استقبال الطلبات غير مُفعّل بعد. راسلينا على إنستغرام مباشرة.',
    rate: 'محاولات كثيرة جداً — حاولي مرة أخرى بعد {wait}.',
    wait: { sec: '{n} ث', min: '{n} د' },
    fail: 'لم يُرسَل الطلب. حاولي مرة أخرى لاحقاً أو راسلينا على إنستغرام.',
  },
}

/**
 * Ник Instagram: латиница, цифры, точка и подчёркивание, до 30 знаков —
 * это и есть правило самой площадки. Один и тот же шаблон проверяет форму в
 * браузере и ручку `/api/collab`: в браузере — чтобы сказать словами до
 * отправки, на сервере — потому что браузеру верить нельзя.
 */
export const INSTAGRAM_HANDLE = /^[A-Za-z0-9._]{1,30}$/
