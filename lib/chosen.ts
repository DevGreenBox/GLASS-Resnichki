/**
 * Подписи страницы «Нас выбирают».
 *
 * Отдельным модулем по той же причине, что и `lib/collab.ts`: словарь нужен
 * странице и двум навигациям, а тащить ради одной ветки весь `lib/content.ts`
 * в бандл шапки незачем.
 *
 * Здесь только проверяемые факты: регистрация знака, сети, в которых бренд
 * действительно стоит, имена, которые названы публично, и цитата основателя.
 * Обещаний, которых бренд не давал, на этой странице быть не должно — её
 * задача снять недоверие, а выдумка его только добавляет.
 */

import type { Locale } from '@/lib/i18n'

export type ChosenCopy = {
  /** Короткая строка для меню: в ряду из семи пунктов длинная не встаёт. */
  nav: string
  /** Заголовок самой страницы — ему тесниться не нужно. */
  title: string
  lead: string
  manifesto: string
  points: { term: string; body: string }[]
  statsLabel: string
  stats: { mark: string; label: string }[]
  quote: string
  quoteAuthor: string
  ctaTitle: string
  ctaLabel: string
  ctaCollab: string
}

export const CHOSEN_UI: Record<Locale, ChosenCopy> = {
  ru: {
    nav: 'Нас выбирают',
    title: 'Нас выбирают',
    lead: 'GLASS EYELASHES — профессиональный бренд пучковых ресниц, основанный в 2021 году визажистом Светланой Лелари.',
    manifesto: 'Марка с зарегистрированным именем — её выбирают бьюти-сети и артисты.',
    points: [
      {
        term: 'Зарегистрированная марка',
        body: 'GLASS EYELASHES™ — исключительное право на товарный знак и линейки. Официальная регистрация, а не безымянный товар с рынка.',
      },
      {
        term: '«Золотое яблоко»',
        body: 'Ресницы отобраны в ассортимент крупнейшей сети бьюти-ритейла — туда, где отбор проходит не каждый бренд.',
      },
      {
        term: 'Выбор артистов и визажистов',
        body: 'Ресницы выбирают Анна Асти и Гоар Аветисян. Бренд — постоянный партнёр мастер-классов ведущих визажистов индустрии.',
      },
      {
        term: 'Разработано визажистом',
        body: 'Основатель — практикующий визажист. Образцы тестировались месяцами на разных фабриках, эксклюзивные формы — собственные эскизы.',
      },
    ],
    statsLabel: 'В цифрах',
    stats: [
      { mark: '2021', label: 'Год основания' },
      { mark: '60+', label: 'Форм ресниц' },
      { mark: '6', label: 'Стран поставок' },
    ],
    quote:
      'Мне хотелось сделать по-настоящему качественный продукт. Я заказывала образцы на разных фабриках, тестировала их месяцами, выявляла сильные и слабые стороны. Весь дизайн от и до — моя задумка.',
    quoteAuthor: 'Светлана Лелари, основатель GLASS EYELASHES',
    ctaTitle: 'Выберите свою линейку.',
    ctaLabel: 'В каталог',
    ctaCollab: 'Хочу сотрудничать',
  },
  en: {
    nav: 'Why us',
    title: 'Why they choose us',
    lead: 'GLASS EYELASHES is a professional cluster-lash brand, founded in 2021 by makeup artist Svetlana Lelari.',
    manifesto: 'A brand with a registered name — chosen by beauty retailers and artists.',
    points: [
      {
        term: 'A registered brand',
        body: 'GLASS EYELASHES™ holds exclusive rights to the trademark and its lines. An official registration, not an anonymous market product.',
      },
      {
        term: 'Gold Apple',
        body: 'The lashes are selected into the range of the largest beauty retailer — where not every brand makes the cut.',
      },
      {
        term: 'Chosen by artists',
        body: 'Worn by Anna Asti and Goar Avetisyan. The brand is a standing partner of master-classes by leading industry makeup artists.',
      },
      {
        term: 'Made by a makeup artist',
        body: 'The founder is a practising makeup artist. Samples were tested for months across factories; the exclusive forms are her own sketches.',
      },
    ],
    statsLabel: 'In numbers',
    stats: [
      { mark: '2021', label: 'Founded' },
      { mark: '60+', label: 'Lash forms' },
      { mark: '6', label: 'Countries' },
    ],
    quote:
      'I wanted to make a genuinely high-quality product. I ordered samples from different factories, tested them for months, mapped their strengths and weaknesses. Every part of the design is mine.',
    quoteAuthor: 'Svetlana Lelari, founder of GLASS EYELASHES',
    ctaTitle: 'Choose your line.',
    ctaLabel: 'To the catalog',
    ctaCollab: 'I want to collaborate',
  },
  ar: {
    nav: 'لماذا نحن',
    title: 'لماذا يختاروننا',
    lead: 'GLASS EYELASHES علامة احترافية للرموش الخصلية، تأسّست عام 2021 على يد خبيرة المكياج سفيتلانا ليلاري.',
    manifesto: 'علامة باسم مسجّل — يختارها تجار التجميل والفنانون.',
    points: [
      {
        term: 'علامة مسجّلة',
        body: 'تملك GLASS EYELASHES™ حقوقاً حصرية للعلامة التجارية وتشكيلاتها. تسجيل رسمي، لا منتج مجهول من السوق.',
      },
      {
        term: '«غولد أبل»',
        body: 'اختيرت الرموش ضمن تشكيلة أكبر متجر لمستحضرات التجميل — حيث لا تنجح كل علامة في الدخول.',
      },
      {
        term: 'خيار الفنانين وخبراء المكياج',
        body: 'يرتديها كل من آنا آستي وغوار أفيتيسيان. والعلامة شريك دائم في دورات كبار خبراء المكياج في القطاع.',
      },
      {
        term: 'من تصميم خبيرة مكياج',
        body: 'المؤسِّسة خبيرة مكياج ممارِسة. اختُبرت العيّنات لأشهر في مصانع مختلفة، والأشكال الحصرية من رسوماتها الخاصة.',
      },
    ],
    statsLabel: 'بالأرقام',
    stats: [
      { mark: '2021', label: 'سنة التأسيس' },
      { mark: '+60', label: 'شكل رموش' },
      { mark: '6', label: 'دول' },
    ],
    quote:
      'أردت أن أصنع منتجاً عالي الجودة حقاً. طلبت عيّنات من مصانع مختلفة، واختبرتها لأشهر، ورصدت نقاط قوّتها وضعفها. التصميم بالكامل من فكري.',
    quoteAuthor: 'سفيتلانا ليلاري، مؤسِّسة GLASS EYELASHES',
    ctaTitle: 'اختاري تشكيلتكِ.',
    ctaLabel: 'إلى الكتالوج',
    ctaCollab: 'أريد التعاون',
  },
}
