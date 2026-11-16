import Link from 'next/link'
import Image from 'next/image'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { BRAND, CONTENT, MAKER, fillFree, fillSeller, type Seller } from '@/lib/content'
import { getFreeDelivery, getSeller } from '@/lib/admik-seller'
import { LOCALES, formatAmount, isLocale, type Locale } from '@/lib/i18n'
import { Header } from '@/components/site/Header'
import { Footer } from '@/components/site/Footer'
import { ReturnMail } from '@/components/site/ReturnMail'
import { SellerContacts } from '@/components/site/SellerContacts'
import { socialList } from '@/lib/seller-links'

/**
 * Служебные страницы: о бренде, контакты, доставка, возврат, конфиденциальность.
 *
 * До этого четыре ссылки футера вели в каталог — покупатель, ищущий условия
 * возврата, попадал на витрину. Пять страниц собраны одним маршрутом: у них
 * общая раскладка и разный только текст, отдельные файлы были бы копиями.
 *
 * Придумывать юридические формулировки за клиента нельзя. Где порядка от
 * бренда нет (возврат нераспечатанного товара), текст отсылает к менеджеру и
 * его контактам, а не стоит меткой `— ДАННЫЕ —`, как раньше (аудит E-01):
 * метка была пометкой для заказчика на боевой странице. Придёт текст —
 * правка одного абзаца в lib/content.ts. Реквизиты и порог бесплатной
 * доставки владелица задаёт в админке — оттуда они и приходят (`getSeller`,
 * `getFreeDelivery`).
 */

export const INFO_SLUGS = ['about', 'contacts', 'delivery', 'returns', 'privacy'] as const
export type InfoSlug = (typeof INFO_SLUGS)[number]

const isInfoSlug = (v: string): v is InfoSlug => (INFO_SLUGS as readonly string[]).includes(v)

/**
 * Действие в конце страницы.
 *
 * Одинаковое «в каталог» на всех пяти было простым, но неверным: со страницы
 * возврата человек уходит оформлять возврат, а не выбирать ресницы. Формы
 * возврата на сайте нет — прежняя кнопка вела в форму кабинета, которая
 * ничего не отправляла (аудит E-04), — поэтому у возврата своё действие:
 * письмо продавцу и его контакты (`ReturnContacts`). Остальные четыре
 * действительно ведут к выбору — там «в каталог» и остаётся.
 */
type Copy = (typeof CONTENT)[Locale]

const CTA: Record<Exclude<InfoSlug, 'returns'>, { href: (l: Locale) => string; label: (t: Copy) => string }> = {
  about: { href: (l) => `/${l}/catalog`, label: (t) => t.cart.toShop },
  contacts: { href: (l) => `/${l}/catalog`, label: (t) => t.cart.toShop },
  delivery: { href: (l) => `/${l}/catalog`, label: (t) => t.cart.toShop },
  privacy: { href: (l) => `/${l}/catalog`, label: (t) => t.cart.toShop },
}

/**
 * Кадр страницы. Съёмка бренда от 15 августа, кроме «о бренде» — там модели.
 *
 * Пропорция у каждого своя и подобрана так, чтобы кадр во всю высоту левой
 * колонки укладывался в свои пять колонок по ширине. Иначе он упирается в
 * ширину раньше, чем добирает высоту, и снизу с верхом остаются поля — та
 * самая пустота внутри рамки, которой здесь быть не должно.
 *
 * Отсюда и разные формы: под короткий текст доставки и политики — лежачий
 * 4:3, под буклет контактов — квадрат, под рассказ о бренде — вертикаль.
 */
const ART: Record<InfoSlug, { src: string; w: number; h: number }> = {
  about: { src: '/media/about.jpg', w: 1000, h: 1408 },
  contacts: { src: '/media/info-contacts.jpg', w: 1200, h: 1200 },
  delivery: { src: '/media/info-delivery.jpg', w: 1333, h: 1000 },
  returns: { src: '/media/info-returns.jpg', w: 1333, h: 1000 },
  privacy: { src: '/media/info-privacy.jpg', w: 1333, h: 1000 },
}

export function generateStaticParams() {
  return LOCALES.flatMap((lang) => INFO_SLUGS.map((slug) => ({ lang, slug })))
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string; slug: string }>
}): Promise<Metadata> {
  const { lang, slug } = await params
  if (!isLocale(lang) || !isInfoSlug(slug)) return {}
  const page = CONTENT[lang].info[slug]
  return {
    title: page.title,
    description: page.lead,
    alternates: {
      canonical: `/${lang}/info/${slug}`,
      languages: Object.fromEntries(LOCALES.map((l) => [l, `/${l}/info/${slug}`])),
    },
  }
}

export default async function InfoPage({
  params,
}: {
  params: Promise<{ lang: string; slug: string }>
}) {
  const { lang, slug } = await params
  if (!isLocale(lang) || !isInfoSlug(slug)) notFound()
  const t = CONTENT[lang]
  const page = t.info[slug]
  /* Продавец из админки: он нужен контактам и политике, а подвал всё равно
     запрашивает его на каждой странице — второе обращение берёт из кэша. */
  const seller = await getSeller()
  /* Порог бесплатной доставки — из того же ответа настроек (`getFreeDelivery`);
     нужен он только тексту доставки, остальным страницам метка `{free}` не
     встречается. */
  const free = slug === 'delivery' ? await getFreeDelivery() : null
  const freeSum = free ? formatAmount(free, 'RUB', lang) : null
  /* Доставка — единственная страница с таблицей во всю ширину сетки, и
     заголовок с первой строкой у неё тоже идут во всю ширину: над таблицей,
     а не сбоку от неё. */
  /* «О бренде» — единственная страница, где текст не отвечает на вопрос, а
     рассказывает. Отсюда своя раскладка: колонка уже и отступлена на одну
     колонку от края, кадр лежачий и выровнен по середине текста. */
  const story = slug === 'about'
  /* Кадр остался на одной странице из пяти — у политики, где он показывает
     то, о чём страница и говорит: коробку не вскрывают. На остальных текст
     отвечает на вопрос, и фотография рядом с ответом ничего не прибавляла.

     Заголовок и первая строка выходят из колонки на всю ширину там, где ниже
     идёт что-то во всю ширину: у доставки таблица, у бренда — три столбца
     рассказа. */
  const art = slug === 'privacy'
  const wide = story || slug === 'delivery'

  return (
    <>
      <Header lang={lang} />
      <main id="main" tabIndex={-1}>
        <article className="sec">
          <div className="wrap">
            <nav aria-label={t.catalog.breadcrumbs}>
              <ol className="t-label t-muted flex flex-wrap items-center gap-2">
                <li>
                  <Link href={`/${lang}`} className="lnk tap-sm">
                    {BRAND}
                  </Link>
                </li>
                <li aria-hidden="true">/</li>
                <li aria-current="page" className="text-[var(--color-ink)]">
                  {page.title}
                </li>
              </ol>
            </nav>

            {/* Две колонки на всю страницу: слева заголовок, текст и
                действие, справа кадр во всю их высоту. Между ними колонка
                пустоты — она и держит их как две вещи, а не как текст с
                подписанной картинкой.

                Заголовок стоит в левой колонке, а не отдельной строкой над
                обеими: кадр должен идти с ним вровень, а не начинаться ниже.
                Шести колонок «Конфиденциальности» хватает — в четырёх это
                слово требовало вдвое больше места, чем там было.

                Предел в 36em держит длину строки: шесть колонок на широком
                мониторе дают шестьсот пикселей, и это ровно та мера, после
                которой глаз перестаёт находить начало следующей строки.

                Доставка — исключение: у неё есть таблица, которая адресована
                всей ширине, и первая строка стоит над ней, а не в колонке. */}
            <div className="mt-8 grid gap-10 lg:grid-cols-12 lg:gap-[var(--col-gap)]">
              {wide ? (
                <>
                  <h1 className="t-h2 lg:col-span-12">{page.title}</h1>

                  {/* Строка бренда о себе — набором заголовка, между именем
                      раздела и рассказом. Раньше она стояла последним абзацем
                      и терялась среди характеристик линеек, хотя это
                      единственное предложение здесь, которое бренд говорит о
                      себе, а не о товаре. */}
                  {'claim' in page ? <p className="t-h3 lg:col-span-12">{page.claim}</p> : null}

                  <p className="t-lead max-w-[36em] lg:col-span-12">{page.lead}</p>

                  {/* Таблица во всю ширину сетки и на бумаге, как вся
                      страница: отделять её плоскостью незачем — она и так
                      единственное, что стоит между заголовком и объяснениями. */}
                  {slug === 'delivery' ? (
                    <div className="lg:col-span-12">
                      <DeliveryTable lang={lang} />
                    </div>
                  ) : null}
                </>
              ) : null}

              {/* Колонка не тянется под кадр: её высота — это её содержимое, и
                  по ней меряется кадр, а не наоборот. */}
              {/* Колонка объявлена контейнером: от её ширины считается кегль
                  заголовка на странице политики. */}
              <div
                /* Мера в 36em держится там, где текст отвечает на вопрос:
                   без кадра рядом полоса разъезжается на всю сетку, и строка
                   перестаёт читаться. Два исключения. Доставка: текст идёт
                   тремя столбцами, и каждый держит меру сам. Бренд: строки
                   набраны во всю ширину колонки по решению клиента — колонка
                   начинается на пятой и доходит до края сетки. */
                className={`[container-type:inline-size] lg:self-start ${
                  wide ? 'lg:col-span-12' : 'max-w-[36em] lg:col-span-6'
                }`}
              >
                {wide ? null : (
                  <>
                    {/* «Конфиденциальность» — восемнадцать букв без единого
                        места для переноса, и полным кеглем оно шире колонки на
                        всех ширинах. Только у него кегль привязан к ширине
                        колонки; двух таких заголовков сразу на экране не
                        бывает, и разницы никто не увидит. */}
                    <h1 className={`t-h2 ${slug === 'privacy' ? 't-h2-fit' : ''}`}>
                      {page.title}
                    </h1>
                    <p className="t-lead mt-6">{page.lead}</p>
                  </>
                )}

                {'body' in page ? (
                  /* Три абзаца встают тремя столбцами. У доставки это три
                     независимых уточнения к таблице, у бренда — подход,
                     свойство и состав линеек: ни то ни другое не читают
                     подряд, и столбиком они выглядели бы продолжением текста.

                     Над каждым столбцом линия — та же, что отделяет строки
                     таблицы и позиции футера. Она и делает из трёх абзацев три
                     вещи: без неё столбцы читаются одной колонкой, разорванной
                     по случайным местам. */
                  <div
                    className={
                      wide
                        ? 'mt-14 grid gap-x-[var(--col-gap)] gap-y-10 lg:grid-cols-12'
                        : 'mt-8 flex flex-col gap-5'
                    }
                  >
                    {page.body.map((par) => fillFree(fillSeller(par, seller), lang, freeSum)).map((par) => (
                      <p
                        key={par}
                        className={`t-lead t-muted ${
                          wide
                            ? 't-lead-wide border-t border-[var(--color-rule)] pt-6 lg:col-span-4'
                            : ''
                        }`}
                      >
                        {par}
                      </p>
                    ))}
                  </div>
                ) : null}

                {slug === 'contacts' ? <ContactList lang={lang} seller={seller} /> : null}

                {/* Действие в конце — то, к которому страница ведёт, а не
                    одинаковое «в каталог» на всех пяти. С возврата пишут
                    продавцу, с остальных — уходят выбирать. */}
                {slug === 'returns' ? (
                  <ReturnContacts lang={lang} seller={seller} />
                ) : (
                  <Link href={CTA[slug].href(lang)} className={`btn btn-wide ${wide ? 'mt-14' : 'mt-10'}`}>
                    {CTA[slug].label(t)}
                  </Link>
                )}
              </div>

              {/* На странице бренда кадр живёт иначе: он лежачий, во всю
                  ширину своих пяти колонок, и выровнен по середине текста. Два
                  лица рядом — композиция сама по себе горизонтальная, в полосе
                  они читаются разворотом, а не обрезком вертикали. Высоту он
                  берёт от собственной пропорции: этой странице нечего
                  выравнивать по строке, ей нужно, чтобы кадр смотрелся.

                  На остальных четырёх кадр во всю высоту левой колонки и без
                  обрезки — а значит,
                  ширину ему задаёт собственная пропорция, а не сетка. Он
                  прижат к правому краю, и его левая кромка гуляет от страницы
                  к странице вместе с длиной текста. Это и есть та пустота,
                  которой полагается быть: снаружи кадра, а не внутри него.

                  Абсолютное положение обязательно. В потоке высоту задавал бы
                  сам кадр — от своих пропорций, — и тянул бы строку сетки, а с
                  ней и колонку текста. Здесь он из потока вынут: строку меряет
                  текст, а кадр берёт её высоту.

                  Кадр у каждой страницы свой и выбран не для украшения: у
                  доставки — закрытая коробка, у возврата она же открытая, у
                  контактов — буклет бренда, у политики — закрытая коробочка. О
                  бренде говорит съёмка с моделями: это единственная страница,
                  где речь о людях, а не о посылке. Её пропорция подобрана под
                  свой блок отдельно: со строкой бренда он выше остальных.

                  До 1024 кадра нет: там текст идёт во всю ширину, и картинка
                  над ним отодвинула бы ответ на вопрос, ради которого сюда
                  пришли. */}
              {/* У бренда кадр стоит у левого поля страницы — на той же
                  линии, что крошки, заголовки и всё остальное на сайте. За
                  поле он не выходит: край окна отбивает его от страницы, а не
                  ставит в один ряд с ней.

                  У бренда текст занимает восемь колонок от левого поля, и
                  кадру остаются последние четыре. Прижат он к началу своей
                  полосы, а не к концу: так он стоит рядом с текстом, а не
                  отъезжает к правому краю через полосу пустоты.

                  У политики кадр справа и через пустую колонку: там текст
                  отвечает на вопрос, и кадр ему не пара, а соседство. */}
              {art ? (
              <div
                className={`rise relative hidden lg:block ${
                  story
                    ? 'lg:col-span-4 lg:col-start-9'
                    : 'lg:col-span-5 lg:col-start-8'
                }`}
              >
                <span className={`absolute inset-0 flex ${story ? 'justify-start' : 'justify-end'}`}>
                  <Image
                    src={ART[slug].src}
                    alt=""
                    width={ART[slug].w}
                    height={ART[slug].h}
                    sizes="(max-width: 1024px) 1px, 40vw"
                    /* Вверх, а не по центру: если ширина колонки не даёт
                       набрать полную высоту, недобор уходит вниз одним полем,
                       а не двумя по краям. */
                    className="h-full w-auto max-w-full object-contain object-top"
                  />
                </span>
              </div>
              ) : null}
            </div>
          </div>
        </article>
      </main>
      <Footer lang={lang} />
    </>
  )
}

/**
 * Способы доставки таблицей.
 *
 * Лид отвечает в одну строку, таблица — по существу: чем везут, куда, за
 * сколько и почём. Абзацы ниже объясняют, почему для одной страны есть выбор,
 * а для другой нет.
 *
 * Строки те же три, что и в корзине, и заведены они там же — переставлять их
 * надо в одном месте.
 *
 * Срок СДЭК — словами «зависит от города», без чисел: его считает перевозчик
 * по адресу, и любое число здесь было бы обещанием, которого бренд не давал.
 * Раньше в ячейке стояла метка `— СРОК —` (аудит E-01). Третья строка —
 * страны, куда заказ оформляет менеджер (lib/checkout-delivery, `servedOnline`):
 * срок и цену там называет он, а не таблица.
 *
 * С 1024 это настоящая таблица: подписи колонок стоят один раз в шапке, а
 * каждый способ занимает одну строку. Ниже — карточки: четыре колонки в
 * 336 px не встают, а горизонтальная прокрутка ради трёх строк плохая цена.
 * Переключает раскладку display: contents — разметка одна на оба случая.
 */
function DeliveryTable({ lang }: { lang: Locale }) {
  const page = CONTENT[lang].info.delivery
  const c = page.methodsCols
  const cells = 'lg:grid lg:grid-cols-12 lg:gap-x-[var(--col-gap)]'

  return (
    <section className="mt-12">
      <h2 className="t-h3">{page.methodsTitle}</h2>

      {/* Шапка таблицы только на широком экране: в карточках подпись стоит у
          каждого значения, и повторять её сверху незачем. */}
      <div className={`t-label t-muted mt-6 hidden border-b border-[var(--color-rule)] pb-3 ${cells}`}>
        <span className="lg:col-span-3">{c.name}</span>
        <span className="lg:col-span-3">{c.zone}</span>
        <span className="lg:col-span-2">{c.time}</span>
        <span className="lg:col-span-4">{c.cost}</span>
      </div>

      <ul>
        {page.methods.map((m) => (
          <li
            key={m.name}
            className={`border-t border-[var(--color-rule)] py-5 lg:items-baseline ${cells}`}
          >
            <p className="t-nav lg:col-span-3">{m.name}</p>

            <dl className={`mt-3 grid gap-x-8 gap-y-2 sm:grid-cols-3 lg:contents`}>
              {(
                [
                  [c.zone, m.zone, 'lg:col-span-3'],
                  [c.time, m.time, 'lg:col-span-2'],
                  [c.cost, m.cost, 'lg:col-span-4'],
                ] as const
              ).map(([label, value, span]) => (
                <div key={label} className={span}>
                  <dt className="t-label t-muted lg:sr-only">{label}</dt>
                  <dd className="t-label pt-1 lg:pt-0">{value}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * Возврат — письмом продавцу: кнопка с готовой темой «Возврат по заказу …»
 * (`ReturnMail`), под ней телефон и почта из админки (`SellerContacts`). Почты
 * нет — только телефон; нет ни того, ни другого — ссылка на контакты.
 */
function ReturnContacts({ lang, seller }: { lang: Locale; seller: Seller }) {
  return (
    <div className="mt-10">
      {seller.email ? <ReturnMail lang={lang} email={seller.email} /> : null}
      <SellerContacts lang={lang} contacts={seller} className={seller.email ? 'mt-8' : ''} />
    </div>
  )
}

/**
 * Контакты — единственная страница со списком полей, а не с абзацами.
 * Поле, которое в админке пустое, не показывается вовсе.
 */
function ContactList({ lang, seller }: { lang: Locale; seller: Seller }) {
  const t = CONTENT[lang]
  /* Телефон и почта — слева направо в любой витрине (`ltr`): в арабской номер
     без изоляции печатался задом наперёд — «000-00-00 900 7+». Остальные
     значения — по-русски, и их направление тоже изолировано (`<bdi>`, то есть
     dir="auto"), как у адресов пунктов выдачи: в арабской витрине индекс из
     начала адреса уезжал в конец строки — «… Д. ,350087 / 532/1, КВ. 3». */
  const rows: { label: string; value: string | null; ltr?: boolean; href?: string }[] = [
    { label: t.info.contacts.phone, value: seller.phone, ltr: true },
    { label: 'E-mail', value: seller.email, ltr: true },
    /* Соцсети из админки (пачка 16) — ссылками: Instagram, WhatsApp, Telegram,
       ВКонтакте; без аккаунта в ссылке их нет (lib/seller-links). */
    ...socialList(seller).map((s) => ({ label: s.name, value: s.label, ltr: true, href: s.href })),
    { label: t.info.contacts.address, value: seller.address },
    /* Изготовитель — юридическое имя производителя товара; продавец ниже
       отдельной строкой, это разные лица и путать их нельзя. */
    { label: t.product.specMaker, value: MAKER },
    { label: t.info.contacts.seller, value: seller.legal },
  ].filter((r) => r.value)
  return (
    <dl className="mt-8">
      {rows.map((r) => (
        <div
          key={r.label}
          className="flex flex-wrap items-baseline justify-between gap-4 border-t border-[var(--color-rule)] py-4"
        >
          <dt className="t-label t-muted">{r.label}</dt>
          <dd className="t-nav">
            {r.href ? (
              <a className="lnk normal-case" href={r.href} target="_blank" rel="noopener noreferrer" dir="ltr">
                {r.value}
              </a>
            ) : r.ltr ? (
              <bdi dir="ltr">{r.value}</bdi>
            ) : (
              <bdi>{r.value}</bdi>
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}
