import Link from 'next/link'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { CONTENT, BRAND, BRAND_SUB, MAKER, fillFree } from '@/lib/content'
import { DEFAULT_LOCALE, LOCALES, isLocale, formatAmount, formatLength, type Locale } from '@/lib/i18n'
import { bySlug, inStock, isSet, productLd } from '@/lib/catalog'
import { getCatalog, pageRetry, shortenForGaps } from '@/lib/admik-catalog'
import { slugFate } from '@/lib/catalog-snapshot'
import { getFreeDelivery, getSeller } from '@/lib/admik-seller'
import { Header } from '@/components/site/Header'
import { Footer } from '@/components/site/Footer'
import { CatalogOffline } from '@/components/site/CatalogOffline'
import { RecentlyViewed } from '@/components/site/RecentlyViewed'
import { ProductCard } from '@/components/site/ProductCard'
import { ProductGallery } from '@/components/site/ProductGallery'
import { ProductBuy } from '@/components/site/ProductBuy'
import { SellerContacts } from '@/components/site/SellerContacts'

/**
 * Все товары на всех трёх языках — витрина маленькая, собираем целиком.
 *
 * Список берётся из админки, а не из файла витрины: иначе страницы собирались
 * бы под товары, которых в магазине уже нет. Slug-и одни на все языки, поэтому
 * каталог запрашивается один раз, на языке по умолчанию.
 *
 * Если на сборке админка недоступна, список выйдет пустым — и это не поломка:
 * Next отрисует карточку по первому обращению и дальше будет держать её в
 * кэше ровно так же. Страницы остаются статическими, а правка товара доезжает
 * до витрины по истечении кэша каталога (ADMIK_CATALOG_TTL).
 */
export async function generateStaticParams() {
  // Через кэш данных: страницы, собранные следом, читают те же записи (ревью 9а8, мелочь 6).
  const { products } = await getCatalog(DEFAULT_LOCALE, 'params')
  return LOCALES.flatMap((lang) => products.map((p) => ({ lang, slug: p.slug })))
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string; slug: string }>
}): Promise<Metadata> {
  const { lang, slug } = await params
  if (!isLocale(lang)) return {}
  const { products } = await getCatalog(lang)
  const product = bySlug(products, slug)
  if (!product) return {}
  return {
    title: product.name[lang],
    // Описания в админке может не быть — тогда строка под названием; нет и
    // её — общее описание витрины (`undefined` оставляет заданное макетом).
    description: product.description[lang] || product.summary[lang] || undefined,
    openGraph: {
      title: `${product.name[lang]} — ${BRAND}`,
      description: product.summary[lang] || product.description[lang],
      type: 'website',
      images: product.images,
    },
    alternates: {
      canonical: `/${lang}/product/${slug}`,
      languages: Object.fromEntries(LOCALES.map((l) => [l, `/${l}/product/${slug}`])),
    },
  }
}

/** Уникальные значения в порядке появления. */
const uniq = (xs: string[]) => [...new Set(xs)]

/**
 * Карточка не прочитана, потому что админка не ответила — весь каталог или
 * одна эта карточка.
 *
 * Отдавать 404 нельзя: товар живой, и минута недоступности админки выбросила
 * бы его из поискового индекса. Поэтому страница остаётся страницей — с
 * шапкой, футером и объяснением словами.
 */
function Unavailable({
  lang,
  card,
  retryIn,
  renderedAt,
}: {
  lang: Locale
  card: boolean
  retryIn: number
  renderedAt: number
}) {
  return (
    <>
      <Header lang={lang} />
      <main id="main" tabIndex={-1}>
        <div className="wrap sec">
          {/* Каталог работает, не загрузилась только эта карточка — так и
              сказано; рядом — «Обновить страницу» и «В каталог» (М-1). */}
          <CatalogOffline lang={lang} card={card} actions retryIn={retryIn} renderedAt={renderedAt} />
        </div>
      </main>
      <Footer lang={lang} />
    </>
  )
}

export default async function ProductPage({
  params,
}: {
  params: Promise<{ lang: string; slug: string }>
}) {
  const { lang, slug } = await params
  if (!isLocale(lang)) notFound()
  const catalog = await getCatalog(lang)
  const { products } = catalog
  const product = bySlug(products, slug)
  if (!product) {
    // Карточку этого товара (или весь список) не дочитали (аудит E-05): 404
    // выбросил бы живой товар из индекса на срок кэша страницы. Страница —
    // «каталог недоступен» и живёт в кэше коротко (`shortenForGaps`). Снят —
    // 404, даже если не дочитана чья-то чужая карточка (пачка 9а+).
    if (slugFate(catalog, slug) === 'unread') {
      await shortenForGaps(catalog, slug)
      // До конца срока этой копии «Обновить» честно отсчитывает секунды (9а4).
      return <Unavailable lang={lang} card={catalog.ok} {...pageRetry(catalog)} />
    }
    notFound()
  }

  const t = CONTENT[lang]
  const available = inStock(product)
  /* Порог бесплатной доставки — из настроек админки, как и считает его
     расчёт корзины. Нет порога — нет и фразы о нём (`fillFree`). Сумма в
     рублях: в рублях её сравнивает админка. */
  const free = await getFreeDelivery()
  const freeSum = free ? formatAmount(free, 'RUB', lang) : null
  /* Телефон и почта продавца — под условиями возврата: их уточняют у
     менеджера (аудит E-01). Подвал зовёт тот же `getSeller` (React `cache`),
     лишнего запроса в админку нет. */
  const seller = await getSeller()
  /* Длина — как её набрали в админке, по-русски; на витрине — на языке
     страницы (`formatLength`, аудит E-10). Неуказанное в админке (`isSet`) не
     печатается: нет ни одного значения — нет и строки, а не «Изгиб —». */
  const lengths = uniq(
    product.variants.map((v) => v.length).filter(isSet).map((l) => formatLength(l, lang)),
  )
  const curls = uniq(product.variants.map((v) => v.curl).filter(isSet))
  /* Название рубрики — из навигации витрины, второго набора строк не заводим.
     Рубрики может не быть вовсе: товар лежит в категории админки, которой
     витрина не знает. Тогда строка «Категория» просто не рисуется — приписать
     товар к рубрике наугад значило бы соврать. */
  const categoryLabel = product.category ? t.nav[product.category] : null
  /**
   * «С этим берут» — то, без чего товар не работает, а не то, что на него
   * похоже. Раньше здесь стояли просто четыре первых по рангу, и на карточке
   * CLASSIC покупателю предлагали BASIC: две почти одинаковые палетки вместо
   * клея и пинцета, без которых первую не наклеить.
   *
   * Правило простое и обратимое: к ресницам показываем уход и инструменты,
   * к уходу и инструментам — ресницы.
   */
  const related = products.filter(
    (p) =>
      p.id !== product.id &&
      (product.category === 'lashes' ? p.category !== 'lashes' : p.category === 'lashes'),
  )
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 4)

  // Микроразметка Product (SEO, п. 10.3 брифа): без пустых полей, см. `productLd`.
  const ld = productLd(product, lang, { brand: `${BRAND} ${BRAND_SUB}`, category: categoryLabel })

  /* Характеристики. Материал и тип кожи стоят только у ресниц: у клея,
     праймера и пинцета «синтетический шёлк» был бы враньём. Страна и
     изготовитель одни на всю марку и стоят везде — это обязательные для
     маркировки сведения, а не описание. */
  const isLashes = product.category === 'lashes'
  const specs: [string, string][] = [
    ...(categoryLabel ? ([[t.catalog.category, categoryLabel]] as [string, string][]) : []),
    ...(lengths.length ? ([[t.catalog.length, lengths.join(', ')]] as [string, string][]) : []),
    ...(curls.length ? ([[t.catalog.curl, curls.join(', ')]] as [string, string][]) : []),
    ...(isLashes
      ? ([
          [t.product.specMaterial, t.product.specMaterialValue],
          [t.product.specSkin, t.product.specSkinValue],
        ] as [string, string][])
      : []),
    [t.product.specCountry, t.product.specCountryValue],
    [t.product.specMaker, MAKER],
    [t.product.sku, product.variants.map((v) => v.sku).join(', ')],
  ]

  return (
    <>
      <Header lang={lang} />
      {/* Запас снизу под липкую полосу покупки: на мобиле она перекрыла бы футер. */}
      <main id="main" tabIndex={-1} className="pb-24 lg:pb-0">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }}
        />

        <nav aria-label={t.catalog.breadcrumbs} className="wrap pt-6">
          <ol className="t-label t-muted flex flex-wrap items-center gap-2">
            <li>
              <Link href={`/${lang}`} className="lnk tap-sm">
                {BRAND}
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li>
              <Link href={`/${lang}/catalog`} className="lnk tap-sm">
                {t.catalog.title}
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" className="text-[var(--color-ink)]">
              {product.name[lang]}
            </li>
          </ol>
        </nav>

        <div className="wrap grid gap-10 pt-6 lg:grid-cols-12 lg:gap-[var(--col-gap)]">
          {/* Галерея липкая: панель покупки длиннее кадра, и при её прокрутке
              товар должен оставаться перед глазами. */}
          <div className="lg:col-span-7">
            <div className="lg:sticky lg:top-[calc(var(--header-h)+1.5rem)]">
              <ProductGallery images={product.images} alt={product.name[lang]} lang={lang} />
            </div>
          </div>

          <div className="lg:col-span-5">
            <h1 className="t-h2">{product.name[lang]}</h1>
            {/* Строки под названием может не быть: в админке краткого описания
                нет как поля, см. `splitText` в lib/admik-catalog.ts. */}
            {product.summary[lang] ? (
              <p className="t-label t-muted mt-3">{product.summary[lang]}</p>
            ) : null}

            <ul className="t-label mt-6 flex flex-col gap-2 border-t border-[var(--color-rule)] pt-6">
              {lengths.length ? (
                <li className="flex justify-between gap-4">
                  <span className="t-muted">{t.catalog.length}</span>
                  <span>{lengths.join(', ')}</span>
                </li>
              ) : null}
              {curls.length ? (
                <li className="flex justify-between gap-4">
                  <span className="t-muted">{t.catalog.curl}</span>
                  <span>{curls.join(', ')}</span>
                </li>
              ) : null}
              <li className="flex justify-between gap-4">
                <span className="t-muted">{t.catalog.availability}</span>
                <span>{available ? t.catalog.inStock : t.catalog.outOfStock}</span>
              </li>
            </ul>

            <div className="mt-8">
              {/* Контакты — для «Нет в наличии»: только те, что и так в подвале. */}
              <ProductBuy
                product={product}
                lang={lang}
                contacts={{
                  phone: seller.phone,
                  email: seller.email,
                  instagram: seller.instagram,
                  whatsapp: seller.whatsapp,
                }}
              />
            </div>
          </div>
        </div>

        {/*
          Раскрывающиеся блоки вместо трёх колонок в ряд.

          Колонок было три и все раскрыты: описание, характеристики, доставка.
          Условий возврата в карточке не было вовсе — за ними нужно было уйти
          в футер. Развернуть всё пятью колонками нельзя, они не помещаются;
          развернуть в столбик — три экрана текста перед блоком «с этим берут».

          Открыт по умолчанию только первый: это то, ради чего сюда пришли.
        */}
        <section className="sec">
          <div className="wrap grid gap-10 lg:grid-cols-12 lg:gap-[var(--col-gap)]">
            <h2 className="t-h2 lg:col-span-4">{t.product.about}</h2>

            <div className="lg:col-span-7 lg:col-start-6">
              {/* Описания в админке может не быть. Пустой блок «Описание»
                  читается как сбой, а заглушка «— ОПИСАНИЕ —» — это текст,
                  которого бренд не писал. Поэтому блока просто нет. */}
              {product.description[lang] ? (
                <details className="acc" open>
                  <summary className="t-h3">{t.product.description}</summary>
                  <div className="acc-body">
                    <p className="t-lead t-muted">{product.description[lang]}</p>
                  </div>
                </details>
              ) : null}

              <details className="acc">
                <summary className="t-h3">{t.product.specs}</summary>
                <div className="acc-body">
                  <dl className="t-label flex flex-col gap-3">
                    {specs.map(([k, v]) => (
                      <div
                        key={k}
                        className="flex flex-wrap items-baseline justify-between gap-4 border-t border-[var(--color-rule)] pt-3"
                      >
                        <dt className="t-muted">{k}</dt>
                        <dd>{v}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              </details>

              {/* Применение — только у ресниц: у клея и пинцета своя инструкция,
                  а у праймера её нет вовсе. Предупреждение про клей стоит
                  последним и отдельной строкой: это единственное, что человек
                  обязан узнать до покупки, а не после.

                  Абзацы здесь и ниже набраны как «Описание» и текст тех же
                  условий на страницах «Доставка» и «Возврат»: 11 px прописными
                  с разрядкой годится для меток, а условия в двести знаков так
                  не читаются (З-8). */}
              {isLashes ? (
                <details className="acc">
                  <summary className="t-h3">{t.product.usage}</summary>
                  <div className="acc-body flex flex-col gap-4">
                    {t.product.usageBody.map((par) => (
                      <p key={par} className="t-lead t-muted">
                        {par}
                      </p>
                    ))}
                    <p className="t-lead">{t.product.noGlue}</p>
                  </div>
                </details>
              ) : null}

              <details className="acc">
                <summary className="t-h3">{t.footer.delivery}</summary>
                <div className="acc-body flex flex-col gap-4">
                  {t.info.delivery.body.map((par) => fillFree(par, lang, freeSum)).map((par) => (
                    <p key={par} className="t-lead t-muted">
                      {par}
                    </p>
                  ))}
                  <p>
                    <Link href={`/${lang}/info/delivery`} className="lnk tap-sm t-label">
                      {t.footer.delivery}
                    </Link>
                  </p>
                </div>
              </details>

              <details className="acc">
                <summary className="t-h3">{t.footer.returns}</summary>
                <div className="acc-body flex flex-col gap-4">
                  {t.info.returns.body.map((par) => (
                    <p key={par} className="t-lead t-muted">
                      {par}
                    </p>
                  ))}
                  <SellerContacts lang={lang} contacts={seller} className="" />
                  <p>
                    <Link href={`/${lang}/info/returns`} className="lnk tap-sm t-label">
                      {t.footer.returns}
                    </Link>
                  </p>
                </div>
              </details>

              <hr className="hr" />
            </div>
          </div>
        </section>

        {related.length > 0 ? (
          <section className="sec">
            <div className="wrap">
              <h2 className="t-h2 rise">{t.product.related}</h2>
              <div className="mt-8 grid grid-cols-12 gap-x-[var(--col-gap)] gap-y-10">
                {related.map((p, i) => (
                  <div
                    key={p.id}
                    className="rise col-span-6 lg:col-span-3"
                    data-rise-delay={`${i * 70}ms`}
                  >
                    <ProductCard product={p} lang={lang} />
                  </div>
                ))}
              </div>
            </div>
          </section>
        ) : null}
        <RecentlyViewed slug={product.slug} lang={lang} />

        {/* Действие в конце страницы. Липкая полоса покупки предлагает этот
            товар и следует за человеком всю страницу; здесь предложение
            другое — тому, кто дочитал до конца и этот товар не взял, нужен
            выход не в корзину, а обратно к выбору. */}
        <section className="sec border-t border-[var(--color-rule)]">
          <div className="wrap flex flex-wrap items-baseline justify-between gap-6">
            <p className="t-h3 max-w-md">{t.blocks.finderTitle}</p>
            <Link href={`/${lang}/catalog`} className="btn btn-wide">
              {t.cart.toShop}
            </Link>
          </div>
        </section>
      </main>
      <Footer lang={lang} />
    </>
  )
}
