import Link from 'next/link'
import Image from 'next/image'
import { CONTENT } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import { bySlug, pickBySlugs, type Product } from '@/lib/catalog'
import { lookQuery, lookSpec, visibleLooks } from '@/lib/looks'
import { AddToCart } from '@/components/site/AddToCart'
import { PhotoBlank } from '@/components/site/PhotoBlank'
import { LashFinder } from '@/components/site/LashFinder'
import { Clip } from '@/components/site/Clip'
import { KitButton } from '@/components/site/KitButton'

/**
 * Блоки главной по продающей структуре, присланной клиентом:
 * желание → продукт → образы → результат → качество → доверие → выбор → покупка.
 *
 * Все блоки лежат в одном файле сознательно: это не переиспользуемые
 * компоненты, а одна страница, разобранная на части. Порядок здесь — порядок
 * на экране, и читать его надо сверху вниз.
 *
 * Блоки, для которых у бренда нет материала, — «до и после» и отзывы — на
 * витрине не рисуются вовсе, пока материала нет (аудит E-02). Раньше на их
 * месте стояли пустые рамки с пометками для заказчика: «съёмку ждём от
 * клиента», «— ОТЗЫВ —». Покупательнице это читалось как недоделанный сайт.
 * Включаются они данными, а не правкой разметки: кадрами в `BEFORE_AFTER`
 * и текстами в `CONTENT[lang].blocks.reviews`.
 */

/* ─── Слот под материал, которого ещё нет ──────────────────────────────────
   Пунктирная рамка и подпись читаются как место, оставленное намеренно.
   Заливки нет: четыре залитых плитки встык сливались в одно серое поле во всю
   ширину и читались как поломка вёрстки, а не как ожидание съёмки.
   Чужая фотография на этом месте читалась бы как обман. */
function Slot({ label, className = '' }: { label: string; className?: string }) {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-4 border border-dashed border-[var(--color-rule)] ${className}`}
    >
      <Image
        src="/media/logo-mark.png"
        alt=""
        width={210}
        height={254}
        aria-hidden="true"
        className="h-8 w-auto opacity-15"
      />
      <span className="t-label t-muted px-4 text-center">{label}</span>
    </div>
  )
}

/* ─── 02. Продукт ──────────────────────────────────────────────────────────
   Сразу после эмоционального входа — то, что продаётся: одна позиция крупно,
   название, описание, цена, действие. Здесь покупатель впервые понимает,
   что за товар перед ним. */
export function FeatureBlock({ lang, products }: { lang: Locale; products: Product[] }) {
  const t = CONTENT[lang]
  /* Витрина выбрала показывать здесь MODERN BRIDE; нет её в каталоге админки —
     берём первый по порядку. Пуст весь каталог (админка не ответила) — блока
     нет: рамка с пустым названием и ценой читалась бы как поломка. */
  const product = bySlug(products, 'modern-bride') ?? products[0]
  if (!product) return null
  const href = `/${lang}/product/${product.slug}`

  return (
    <section className="sec">
      <div className="wrap grid items-center gap-10 lg:grid-cols-12 lg:gap-[var(--col-gap)]">
        {/* Квадрат, а не 4:3: съёмка бренда квадратная, и в широкой плитке
            коробка повисала в пустоте с двух сторон. */}
        <div className="lg:col-span-6">
          <Link href={href} className="rise block aspect-square">
            {/* Фотографии может не быть ни в админке, ни в съёмке бренда —
                тогда честная заглушка вместо битого кадра. */}
            {product.images[0] ? (
              <span className="tile block h-full w-full">
                <Image
                  src={product.images[0]}
                  alt={product.name[lang]}
                  width={1200}
                  height={1200}
                  sizes="(max-width: 1024px) 100vw, 50vw"
                />
              </span>
            ) : (
              <PhotoBlank name={product.name[lang]} />
            )}
          </Link>
        </div>

        {/* Пять колонок, а не четыре: в четырёх «MODERN BRIDE» не встаёт в
            строку и рвётся между словами, а название линейки — то, ради чего
            блок здесь стоит. Правый край держится за край сетки, слева
            остаётся пустая колонка между кадром и текстом. */}
        <div className="lg:col-span-5 lg:col-start-8">
          <p className="t-label t-muted">{t.blocks.featureKicker}</p>
          <h2 className="t-h2 mt-4">
            <Link href={href} className="lnk">
              {product.name[lang]}
            </Link>
          </h2>
          {product.description[lang] ? (
            <p className="t-lead t-muted mt-5">{product.description[lang]}</p>
          ) : null}
          <div className="mt-8">
            <AddToCart product={product} lang={lang} href={href} />
          </div>
        </div>
      </div>
    </section>
  )
}

/* ─── 03. Образы ───────────────────────────────────────────────────────────
   Главный блок структуры. Женщина выбирает не характеристику, а образ,
   поэтому крупно стоит имя образа и эффект, а длина и изгиб — подписью:
   ими блок и фильтрует каталог. Это же место закрывает провал каталога,
   где длину и изгиб предлагали выбрать девятью текстовыми чекбоксами.

   Плоскость чёрная — единственный тёмный экран в верхней половине страницы. */

export function LooksBlock({ lang, products }: { lang: Locale; products: Product[] }) {
  const t = CONTENT[lang]
  /* Только образы, под которые в каталоге админки есть товары (аудит E-03):
     образ с нулём вёл в «Ничего не нашлось». Не осталось ни одного — ряда нет,
     а подбор по длине и изгибу ниже остаётся: он строится по самому каталогу. */
  const looks = visibleLooks(products)

  return (
    <section id="looks" className="on-ink sec-tall scroll-mt-24">
      <div className="wrap">
        <h2 className="t-h2">{t.blocks.looksTitle}</h2>

        {/* На телефоне это лента: четыре плитки в две строки занимали 1428 px
            и ломали подписи по слогам — «мягкий, / незаметный». Лентой они
            встают в одну строку, каждая вдвое шире, подписи не переносятся.
            С 1024 лента разворачивается в прежний ряд из четырёх. */}
        {looks.length > 0 ? (
          <ul className="mrail rail-looks mt-10 sm:grid sm:grid-cols-12 sm:gap-x-[var(--col-gap)] sm:gap-y-8">
            {looks.map(({ index, look: source, image, curls }) => {
              const look = t.blocks.looks[index]
              if (!look) return null
              return (
                <li key={look.name} className="sm:col-span-6 lg:col-span-3">
                  <Link href={`/${lang}/catalog?${lookQuery(products, source)}`} className="group block">
                    {/* Квадрат, а не 3/4: съёмка квадратная, и в вертикальной
                        плитке упаковку срезало по бокам. */}
                    <span className="tile rise block aspect-square">
                      <Image
                        src={image}
                        alt=""
                        width={1200}
                        height={1200}
                        sizes="(max-width: 1024px) 50vw, 23vw"
                        className="opacity-90 transition-opacity duration-500 group-hover:opacity-100"
                      />
                    </span>
                    {/* Имя образа — крупно, характеристика — мелко и приглушённо.
                        Порядок обратный привычной карточке товара намеренно. */}
                    <span className="mt-4 block t-h3">{look.name}</span>
                    <span className="mt-1 block t-label t-muted">{look.effect}</span>
                    <span className="mt-2 block t-label">{lookSpec(look.spec, curls, lang)}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        ) : null}

        {/* Под лентой — вход во весь раздел: на узком экране виден полтора
            образа из четырёх, и без этой кнопки остальные надо искать вбок. */}
        <Link href={`/${lang}/catalog?category=lashes`} className="rail-more t-nav lg:hidden">
          {t.home.all}
        </Link>

        <LashFinder lang={lang} />
      </div>
    </section>
  )
}

/* ─── 04. Как это выглядит ─────────────────────────────────────────────────
   По структуре: упаковка → пучки → лицо → образ.

   Все четыре кадра — съёмка бренда. Последним закрылся второй: макро самих
   пучков не было ни в архиве, ни в первой съёмке, и на его месте больше года
   стояла честная пустая рамка. Кадр пришёл со съёмкой от 15 августа.

   Упаковка — не фотография, а распаковка: коробку открывают, и это ровно то,
   что подпись и обещает. Девять секунд из сорока двух исходных — ровно до
   того места, где ролик уходит в лотки: они уже стоят соседним кадром, и
   повторять их значит рассказывать одно дважды. */
/**
 * Содержимое шагов «как это выглядит», по номеру шага. У шага либо ролик,
 * либо фотография; пропуск означал бы, что съёмки этого шага у бренда нет, и
 * на его месте вставала бы пустая рамка.
 */
const SHOTS: (undefined | { src: string; poster: string } | { photo: string })[] = [
  { src: '/media/lash-tray.mp4', poster: '/media/lash-tray-poster.jpg' },
  { photo: '/media/lash-macro.jpg' },
  { src: '/media/face-clip.mp4', poster: '/media/face-clip-poster.jpg' },
  { src: '/media/look-clip.mp4', poster: '/media/look-clip-poster.jpg' },
]

export function RealLifeBlock({ lang }: { lang: Locale }) {
  const t = CONTENT[lang]

  return (
    <section className="sec">
      <div className="wrap">
        <div className="flex flex-wrap items-baseline justify-between gap-6">
          <h2 className="t-h2">{t.blocks.realTitle}</h2>
          <p className="t-label t-muted max-w-sm">{t.blocks.realNote}</p>
        </div>

        {/* Лента фокусируема: внутри карточек нет ссылок, и без tabindex с
            клавиатуры её нечем прокрутить — видны были бы две карточки из
            четырёх. Имя берём у заголовка блока, чтобы остановка в обходе
            объявлялась осмысленно. */}
        <ol
          tabIndex={0}
          aria-label={t.blocks.realTitle}
          className="mrail rail-cards mt-10 sm:grid sm:grid-cols-12 sm:gap-x-[var(--col-gap)] sm:gap-y-6"
        >
          {t.blocks.realSteps.map((step, i) => {
            const shot = SHOTS[i]
            return (
              <li key={step} className="sm:col-span-6 lg:col-span-3">
                <div className="aspect-[3/4]">
                  {shot && 'src' in shot ? (
                    <Clip src={shot.src} poster={shot.poster} label={step} />
                  ) : shot ? (
                    <span className="tile drift rise block h-full">
                      <Image
                        src={shot.photo}
                        alt=""
                        width={1080}
                        height={1440}
                        sizes="(max-width: 640px) 60vw, (max-width: 1024px) 50vw, 23vw"
                      />
                    </span>
                  ) : (
                    <Slot label={step} className="h-full" />
                  )}
                </div>
                <p className="t-label t-muted pt-3">
                  {String(i + 1).padStart(2, '0')} — {step}
                </p>
              </li>
            )
          })}
        </ol>
      </div>
    </section>
  )
}

/* ─── 05. Почему эти ресницы ───────────────────────────────────────────────
   Здесь продаётся качество, и здесь же проще всего соврать. В блоке только
   то, что подтверждено описаниями каталога: плоское основание, цвет, два
   объёма и многоразовая линия. Ни «ручной работы», ни «невесомости» —
   этого в данных бренда нет.

   Единственный блок страницы вовсе без изображений: после четырёх кадров
   подряд чистая типографика читается как пауза. */
export function WhyBlock({ lang }: { lang: Locale }) {
  const t = CONTENT[lang]

  return (
    <section className="sec-tall border-y border-[var(--color-rule)]">
      <div className="wrap">
        <h2 className="t-h2">{t.blocks.whyTitle}</h2>
        <dl className="mt-10">
          {t.blocks.why.map((f) => (
            <div
              key={f.title}
              className="grid gap-2 border-t border-[var(--color-rule)] py-6 sm:grid-cols-12 sm:gap-x-[var(--col-gap)]"
            >
              <dt className="t-h3 sm:col-span-4">{f.title}</dt>
              <dd className="t-lead t-muted sm:col-span-7 sm:col-start-6">{f.body}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}

/* ─── 06. До и после ───────────────────────────────────────────────────────
   Самый сильный продающий блок структуры и единственный, который нечем
   заполнить честно: нужен один глаз в двух состояниях. Два кадра стоят
   встык, без зазора — так видно, что это пара, а не две картинки.

   Съёмки у бренда пока нет, и блока на витрине нет (аудит E-02): пустые
   рамки с подписью «съёмку ждём от клиента» были пометкой для заказчика, а не
   текстом для покупательницы. */
/**
 * Кадры «до и после» — один глаз в двух состояниях, пути в public/media.
 * `null` — съёмки нет, блок не рисуется. Придёт съёмка — вписать сюда оба
 * кадра, и блок встанет на своё место на главной.
 */
const BEFORE_AFTER: { before: string; after: string } | null = null

export function BeforeAfterBlock({ lang }: { lang: Locale }) {
  const t = CONTENT[lang]
  if (!BEFORE_AFTER) return null
  const shots = [
    { label: t.blocks.baBefore, src: BEFORE_AFTER.before },
    { label: t.blocks.baAfter, src: BEFORE_AFTER.after },
  ]

  return (
    <section className="sec">
      <div className="wrap">
        <div className="flex flex-wrap items-baseline justify-between gap-6">
          <h2 className="t-h2">{t.blocks.baTitle}</h2>
          <p className="t-label t-muted max-w-sm">{t.blocks.baNote}</p>
        </div>

        <div className="mt-10 grid grid-cols-12 gap-x-[var(--col-gap)]">
          {shots.map((shot) => (
            <figure key={shot.label} className="col-span-6">
              <span className="tile rise block aspect-[4/5] sm:aspect-[3/2]">
                <Image
                  src={shot.src}
                  alt=""
                  width={1200}
                  height={800}
                  sizes="50vw"
                />
              </span>
              <figcaption className="t-label pt-3">{shot.label}</figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  )
}

/* ─── 07. Коллекции ────────────────────────────────────────────────────────
   Коллекционные линейки бренда. Каждая ведёт на свою карточку товара.

   Раньше здесь стояли выборки по поиску — CLASSIC, BASIC, MIX, FLAMBOYANCE, —
   и собраны они были из разных съёмок: лоток под углом, лоток сверху, пустая
   плитка на месте удалённого кадра. В ряд это читалось как случайный набор.

   Теперь ряд собран из одной съёмки: коробка целиком, крышка на месте,
   карточка линейки читается. Одинаковый ракурс, одинаковый фон, одинаковый
   масштаб — ровно то, ради чего съёмку так и делали.

   Раскладка горизонтальная: на телефоне лента прокручивается вбок, и это
   единственное место страницы, где движение задаёт покупатель, а не сайт. */
/**
 * Какие линейки стоят в ряду и в каком порядке — выбор витрины, а не данные
 * о товаре: у этих шести есть кадр закрытой коробки. Сами товары приходят из
 * админки, и позиция, которой там больше нет, из ряда просто исчезает.
 * Полный список коллекционных линеек для шапки — `COLLECTION_SLUGS`
 * в lib/catalog.ts.
 */
const FEATURED_COLLECTIONS = [
  'modern-bride',
  'luxurious-bride',
  'celebrity-look',
  'caramel-glaze',
  'sun-glare',
  'morning-of-the-bride',
]

export function CollectionsBlock({ lang, products }: { lang: Locale; products: Product[] }) {
  const t = CONTENT[lang]
  /* Ни одной линейки ряда в каталоге админки — блока нет: заголовок
     «Коллекции» над пустой лентой читался как поломка (аудит E-03). */
  const items = pickBySlugs(products, FEATURED_COLLECTIONS)
  if (items.length === 0) return null

  return (
    <section className="sec">
      <div className="wrap flex flex-wrap items-baseline justify-between gap-6">
        <h2 className="t-h2">{t.blocks.collectionsTitle}</h2>
        <p className="t-label t-muted max-w-sm">{t.blocks.collectionsNote}</p>
      </div>

      {/* Плитка квадратная: съёмка коробок квадратная, и в 16/11 у коробки
          срезался верх с логотипом. */}
      <ol className="rail mt-10">
        {items.map((p, i) => {
          return (
            <li key={p.slug} className="rail-item">
              <Link href={`/${lang}/product/${p.slug}`} className="group block">
                <span className="rise block aspect-square">
                  {p.images[0] ? (
                    <span className="tile block h-full w-full">
                      <Image
                        src={p.images[0]}
                        alt={p.name[lang]}
                        width={1200}
                        height={1200}
                        sizes="(max-width: 1024px) 78vw, 24vw"
                      />
                    </span>
                  ) : (
                    <PhotoBlank />
                  )}
                </span>
                <span className="mt-4 flex items-baseline gap-3">
                  <span className="t-label t-muted">{String(i + 1).padStart(2, '0')}</span>
                  <span className="t-h3">{p.slug.replace(/-/g, ' ').toUpperCase()}</span>
                </span>
              </Link>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/* ─── Категории ────────────────────────────────────────────────────────────
   Третья ось навигации. По эффекту покупательница выбирает в блоке образов,
   по линейке — в коллекциях, а по типу товара — только через шапку, куда
   с середины страницы никто не возвращается.

   Без изображений: снимка «категория целиком» у бренда нет, а ставить под
   «Уход» кадр клея значило бы выдать одну позицию за раздел. Считаем позиции —
   это единственная честная подпись, и она же полезная.

   Три строки во всю ширину, а не три колонки: в колонке шириной 340 px слово
   «ИНСТРУМЕНТЫ» наборным шрифтом не помещается и выносит счётчик за экран.
   Заодно блок перестаёт быть очередной сеткой — их на странице уже четыре.

   Плоскость чёрная: между коллекциями и витриной шли четыре светлых блока
   подряд, и полоса без изображений терялась в этой белизне.

   Справа кадр. Строки занимают чуть больше половины ширины — оставшаяся
   треть чёрного поля читалась как незаполненная вёрстка, а не как воздух.
   У кадра свои пропорции 3:4, а строки по нему центрируются. Растянуть его
   по высоте строк не вышло: без заданных пропорций высоту блока начинал
   определять сам снимок и под списком оставалось полтора экрана черноты.

   Снимок отдельный, ни в первом экране, ни в полосе лиц он не участвует:
   одно и то же лицо дважды на странице читается как нехватка материала.
   Фон у него тёмный и сходится с плоскостью блока — кадр не выглядит
   вырезанным прямоугольником на чёрном. */
export function CategoriesBlock({ lang, products }: { lang: Locale; products: Product[] }) {
  const t = CONTENT[lang]
  const cats = [
    { key: 'lashes', label: t.nav.lashes },
    { key: 'care', label: t.nav.care },
    { key: 'tools', label: t.nav.tools },
  ] as const

  return (
    <section className="on-ink sec">
      <div className="wrap grid gap-10 lg:grid-cols-12 lg:gap-[var(--col-gap)] lg:items-center">
        <div className="lg:col-span-7">
        {/* Слово «Категории» — служебная подпись, а не содержание блока:
            набранное тем же кеглем, что и сами категории, оно читалось как
            четвёртый пункт списка. Уровень в разметке остаётся вторым —
            размер и роль в структуре документа это разные вещи. */}
        <h2 className="t-label t-muted">{t.home.categoriesTitle}</h2>
        <ul className="mt-6">
          {cats.map((c) => {
            const count = products.filter((p) => p.category === c.key).length
            return (
              <li key={c.key}>
                <Link
                  href={`/${lang}/catalog?category=${c.key}`}
                  className="group flex items-baseline gap-4 border-t border-[var(--color-rule-ink)] py-7 transition-[padding-inline-start] duration-[var(--dur)] ease-[var(--ease-brand)] hover:ps-3"
                >
                  <span className="t-h2">{c.label}</span>
                  {/* Счётчик стоит вплотную к названию, а не у правого края:
                      через полтора метра пустоты глаз до него не доходит. */}
                  <span className="t-label t-muted">{count}</span>
                </Link>
              </li>
            )
          })}
        </ul>
        </div>

        <div className="tile tile-zoom rise hidden aspect-[3/4] lg:col-span-4 lg:col-start-9 lg:block">
          <Image
            src="/media/categories.jpg"
            alt=""
            width={1500}
            height={2000}
            sizes="(max-width: 1024px) 1px, 30vw"
          />
        </div>
      </div>
    </section>
  )
}

/* ─── 08. Отзывы ───────────────────────────────────────────────────────────
   По структуре — важнее рассказа о себе. Настоящих отзывов у нас нет, и
   выдумывать их запрещено брифом прямо. Раньше здесь стояли три пустые
   рамки «— ОТЗЫВ —» с подписью «сюда встанут настоящие» — пометка для
   заказчика на боевой странице (аудит E-02). Теперь блока нет, пока нет
   отзывов: появятся в `CONTENT[lang].blocks.reviews` — блок встанет и на
   главной, и в каталоге. */
export function ReviewsBlock({ lang }: { lang: Locale }) {
  const t = CONTENT[lang]
  const reviews = t.blocks.reviews
  if (reviews.length === 0) return null

  return (
    <section className="sec border-t border-[var(--color-rule)]">
      <div className="wrap">
        <h2 className="t-h2">{t.blocks.reviewsTitle}</h2>

        {/* Ни звёзд, ни рейтинга: в отзыве только кадр покупательницы, её
            слова и имя. На телефоне — лента, как у остальных рядов карточек;
            ссылок внутри нет, поэтому лента фокусируема сама. */}
        <ul
          tabIndex={0}
          aria-label={t.blocks.reviewsTitle}
          className="mrail rail-cards mt-10 sm:grid sm:grid-cols-12 sm:gap-x-[var(--col-gap)] sm:gap-y-10"
        >
          {reviews.map((r) => (
            <li key={`${r.name}:${r.text}`} className="sm:col-span-6 lg:col-span-4">
              <figure>
                {r.photo ? (
                  <span className="tile rise block aspect-square">
                    <Image
                      src={r.photo}
                      alt=""
                      width={1200}
                      height={1200}
                      sizes="(max-width: 640px) 78vw, (max-width: 1024px) 50vw, 33vw"
                    />
                  </span>
                ) : null}
                <blockquote className={`t-lead ${r.photo ? 'mt-5' : ''}`}>{r.text}</blockquote>
                <figcaption className="t-label t-muted mt-3">{r.name}</figcaption>
              </figure>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

/* ─── 09. Как наносить ─────────────────────────────────────────────────────
   Снимает страх «я сама не справлюсь». Три шага, крупные номера, никаких
   изображений — процесс описывается словами, а показывать его нечем.
   Плоскость чёрная: вторая и последняя тёмная остановка перед финалом. */
export function StepsBlock({ lang }: { lang: Locale }) {
  const t = CONTENT[lang]

  return (
    <section className="on-ink sec-tall">
      <div className="wrap">
        <div className="flex flex-wrap items-center justify-between gap-6">
          <h2 className="t-h2">{t.blocks.stepsTitle}</h2>
          {/* Три шага требуют трёх покупок — кнопка кладёт их разом. */}
          <KitButton lang={lang} />
        </div>

        {/* Три шага на телефоне идут лентой: столбиком они занимали 907 px,
            хотя это одна короткая мысль из трёх частей — её читают подряд, а
            не изучают по очереди, прокручивая экран. */}
        <ol
          tabIndex={0}
          aria-label={t.blocks.stepsTitle}
          className="mrail rail-looks mt-10 sm:mt-12 sm:grid sm:grid-cols-12 sm:gap-x-[var(--col-gap)]"
        >
          {t.blocks.steps.map((s, i) => (
            <li key={s.title} className="border-t border-[var(--color-rule-ink)] pt-6 sm:col-span-4">
              <p className="t-hero" style={{ fontSize: 'clamp(2.5rem, 5vw, 4rem)' }}>
                {String(i + 1).padStart(2, '0')}
              </p>
              <p className="t-h3 mt-4">{s.title}</p>
              <p className="t-lead t-muted mt-2">{s.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

/* ─── 10. Качество ─────────────────────────────────────────────────────────
   По структуре — рационализация уже принятого решения, поэтому не главный
   блок и стоит поздно. В таблице только подтверждённое: строки без данных
   бренда (сертификаты) не показываются вовсе — раньше там стояло
   `— ДАННЫЕ —` (аудит E-02). Появятся документы — строка добавляется в
   `CONTENT[lang].blocks.trust`. */
export function TrustBlock({ lang }: { lang: Locale }) {
  const t = CONTENT[lang]

  return (
    <section className="sec">
      <div className="wrap grid gap-10 lg:grid-cols-12 lg:gap-[var(--col-gap)] lg:items-center">
        <div className="lg:col-span-4">
          <h2 className="t-h2">{t.blocks.trustTitle}</h2>
          <p className="t-label t-muted mt-4">{t.blocks.trustNote}</p>
        </div>
        <dl className="lg:col-span-7 lg:col-start-6">
          {t.blocks.trust.map((row) => (
            <div
              key={row.title}
              className="flex flex-wrap items-baseline justify-between gap-4 border-t border-[var(--color-rule)] py-4"
            >
              <dt className="t-label t-muted">{row.title}</dt>
              <dd className="t-nav">{row.body}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}

/* ─── 11. Финал ────────────────────────────────────────────────────────────
   Последний экран перед футером: только фраза и действие. Ни изображения,
   ни второй ссылки — здесь выбор должен быть один.

   Плоскость белая, хотя тёмная напрашивалась: футер и так чёрный, и две
   чёрные плоскости встык слиплись бы в одну. Белое перед чёрным даёт
   последнюю границу, а строка кеглем героя закрывает страницу тем же
   голосом, каким её открыли. */
export function FinalBlock({ lang }: { lang: Locale }) {
  const t = CONTENT[lang]
  const [l1, l2] = t.blocks.finalTitle.split('\n')

  return (
    <section className="sec-tall border-t border-[var(--color-rule)]">
      <div className="wrap">
        <p className="t-hero">
          {l1}
          <br />
          {l2}
        </p>
        <Link href={`/${lang}/catalog`} className="btn btn-wide mt-10">
          {t.blocks.finalCta}
        </Link>
      </div>
    </section>
  )
}
