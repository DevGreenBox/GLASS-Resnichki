/**
 * Тексты блога и заготовка первых записей.
 *
 * Лежит отдельно от `lib/content.ts` по одной причине: словарь витрины правит
 * дизайнер, а записи блога — клиент из админки. Держать их в одном файле
 * значит каждый раз открывать на правку полторы тысячи строк реквизитов и
 * описаний товара.
 */

import type { Locale } from '@/lib/i18n'

/** Строка на три языка. Один и тот же тип у заголовка, абзаца и подписи. */
export type Localized = Record<Locale, string>

/**
 * Заготовка записи: пока блог не наполнен, страница не должна быть пустой.
 *
 * Текста здесь нет намеренно — вместо него рамки `— ЗАГОЛОВОК ЗАПИСИ —`.
 * Придумывать за клиента, что было на съёмке, нельзя: выдумку опубликуют и
 * не заметят, а пустую рамку видно сразу и закрывают одной записью в админке.
 */
const BLANK_TITLE: Localized = {
  ru: '— ЗАГОЛОВОК ЗАПИСИ —',
  en: '— POST TITLE —',
  ar: '— عنوان المنشور —',
}

const BLANK_BODY: Localized = {
  ru: '— ТЕКСТ ЗАПИСИ: расскажите, что прошло. —',
  en: '— POST TEXT: tell what happened. —',
  ar: '— نص المنشور: احكِ ما حدث. —',
}

/**
 * Съёмки, которые уже лежат в `public/media/events`.
 *
 * Дата пустая: ставить задним числом выдуманный день хуже, чем прочерк —
 * прочерк честно говорит, что день не заполнили.
 */
export const EVENTS_POSTS: {
  id: string
  date: string
  title: Localized
  body: Localized
  media: { src: string; to?: string }[]
}[] = [
  {
    id: 'first',
    date: '',
    title: BLANK_TITLE,
    body: BLANK_BODY,
    media: [
      { src: '/media/events/first-1.jpg' },
      { src: '/media/events/first-2.jpg' },
      { src: '/media/events/first-3.jpg' },
      { src: '/media/events/first-4.jpg' },
      { src: '/media/events/first-5.jpg' },
      { src: '/media/events/first-6.jpg' },
      { src: '/media/events/first-7.jpg' },
    ],
  },
  {
    id: 'second',
    date: '',
    title: BLANK_TITLE,
    body: BLANK_BODY,
    media: [
      { src: '/media/events/second-1.jpg' },
      { src: '/media/events/second-2.jpg' },
      { src: '/media/events/second-3.jpg' },
      { src: '/media/events/second-4.jpg' },
      { src: '/media/events/second-5.jpg' },
    ],
  },
  {
    /* Кадр клея ведёт в карточку товара: запись про него — и есть повод
       купить, а искать товар в каталоге после прочтения никто не станет. */
    id: 'glue',
    date: '',
    title: BLANK_TITLE,
    body: BLANK_BODY,
    media: [{ src: '/media/events/glue-1.jpg', to: 'lash-glue' }],
  },
]

/**
 * Подписи раздела. `nav` отдельно от `title` потому, что в меню строка стоит
 * в один ряд с шестью другими и должна быть короткой, а на самой странице
 * заголовку тесниться не нужно.
 */
export const EVENTS_UI: Record<
  Locale,
  { nav: string; title: string; lead: string; empty: string }
> = {
  ru: {
    nav: 'Блог',
    title: 'Блог',
    lead: 'Мастер-классы, съёмки и новинки бренда — по мере того, как они проходят.',
    empty: 'Пока пусто. Первая запись появится здесь.',
  },
  en: {
    nav: 'Blog',
    title: 'Blog',
    lead: 'Master-classes, shoots and launches — as they happen.',
    empty: 'Nothing yet. The first post will appear here.',
  },
  ar: {
    nav: 'المدوّنة',
    title: 'المدوّنة',
    lead: 'دروس وجلسات تصوير وإصدارات جديدة — أولاً بأول.',
    empty: 'لا شيء بعد. سيظهر أول منشور هنا.',
  },
}
