import Link from 'next/link'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { BRAND, CONTENT } from '@/lib/content'
import { DIR, LOCALES, fallbackLocale, isLocale, pageHref, type Locale } from '@/lib/i18n'
import { EVENTS_UI } from '@/lib/events'
import { getBlogPosts, type BlogPost } from '@/lib/blog'
import { Header } from '@/components/site/Header'
import { Footer } from '@/components/site/Footer'

/**
 * Блог: мастер-классы, съёмки и новинки.
 *
 * Лента, а не сетка карточек с переходом в запись. У бренда это не издание с
 * длинными статьями, а хроника: заголовок, пара строк и кадры. Отдельная
 * страница записи заставляла бы нажимать ради трёх строк, а превью-карточка
 * из них показывала бы одну.
 *
 * `force-dynamic` — потому что записи приходят из админки. На статической
 * странице новая публикация появилась бы только после следующей выкатки.
 * Сама страница рисуется на каждый запрос, но в админку за лентой она не
 * ходит: у запроса свой `revalidate` (lib/blog, `BLOG_TTL`), а он действует
 * и при `force-dynamic` — тот выключает кэш только запросам без своих
 * настроек (Next 16, `patch-fetch`, `noFetchConfigAndForceDynamic`).
 */
export const dynamic = 'force-dynamic'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>
}): Promise<Metadata> {
  const { lang } = await params
  if (!isLocale(lang)) return {}
  const ui = EVENTS_UI[lang]
  return {
    title: ui.title,
    description: ui.lead,
    alternates: {
      canonical: `/${lang}/events`,
      languages: Object.fromEntries(LOCALES.map((l) => [l, `/${l}/events`])),
    },
  }
}

/**
 * Дата записи словами, а не цифрами: «24 сентября 2026 г.» читается с одного
 * взгляда, «2026-09-24» приходится расшифровывать. Пустая и битая дата —
 * пустая строка, и строки с датой нет: подставить сегодняшнюю было бы
 * неправдой, а одинокий прочерк над записью читался как сбой.
 */
function formatDate(iso: string, lang: Locale): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.valueOf())) return ''
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : lang, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date)
}

/** Кадры из админки бывают и видео: формат виден только по расширению. */
function isVideo(src: string): boolean {
  return /\.(mp4|webm|mov)(\?|#|$)/i.test(src)
}

/**
 * Свой сайт по хосту — для ссылок кадров: админка ставит в них и абсолютный
 * адрес витрины (`https://glassowm.com/ru/product/…`). Адрес витрины —
 * `NEXT_PUBLIC_SITE_URL`, а ещё `ADMIK_ORIGIN`: под этим адресом витрина
 * представляется админке.
 */
const OWN_HOSTS = [process.env.NEXT_PUBLIC_SITE_URL, process.env.ADMIK_ORIGIN].flatMap((raw) => {
  try {
    return raw ? [new URL(raw).host] : []
  } catch {
    return []
  }
})

/** Есть ли у записи текст на языке: заголовок или хотя бы один абзац. */
function hasText(post: BlogPost, lang: Locale): boolean {
  return Boolean(post.title[lang].trim() || post.blocks.some((b) => b.text[lang].trim()))
}

export default async function EventsPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()

  const t = CONTENT[lang]
  const ui = EVENTS_UI[lang]
  const posts = await getBlogPosts()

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
                  {ui.title}
                </li>
              </ol>
            </nav>

            <header className="mt-6 max-w-[42rem]">
              <h1 className="t-h2">{ui.title}</h1>
              <p className="t-body t-muted mt-4">{ui.lead}</p>
            </header>

            {/* Пусто — и когда админка не ответила (lib/blog, аудит E-14):
                «пока пусто» вместо старых записей из файла и рамок-заготовок. */}
            {posts.length === 0 ? (
              <div className="mt-16">
                <p className="t-body t-muted">{ui.empty}</p>
                {/* Записей нет — куда дальше: пустая страница без действия читалась концом сайта. */}
                <Link href={`/${lang}/catalog`} className="btn btn-wide mt-8">
                  {t.cart.toShop}
                </Link>
              </div>
            ) : (
              <ol className="mt-12 flex flex-col">
                {posts.map((post) => (
                  <li
                    key={post.id}
                    className="border-t border-[var(--color-rule)] py-8 first:border-t-0 first:pt-0 sm:py-10"
                  >
                    <Post post={post} lang={lang} />
                  </li>
                ))}
              </ol>
            )}
          </div>
        </article>
      </main>
      <Footer lang={lang} />
    </>
  )
}

/**
 * Запись ленты. Без перевода на язык страницы — на языке оригинала
 * (`fallbackLocale`: русский, базовый язык админки), а не дата над пустым
 * местом: так же админка отдаёт и карточку товара без перевода. Такая запись
 * помечена своим языком и направлением — русский текст на арабской странице
 * идёт слева направо.
 */
function Post({ post, lang }: { post: BlogPost; lang: Locale }) {
  const shown = fallbackLocale(lang, (l) => hasText(post, l))
  const title = post.title[shown]
  const date = formatDate(post.date, shown)
  return (
    <article
      className="flex flex-col gap-6"
      {...(shown === lang ? {} : { lang: shown, dir: DIR[shown] })}
    >
      {date || title ? (
        <div>
          {date ? <p className="t-label t-muted">{date}</p> : null}
          {title ? <h2 className={`t-h3${date ? ' mt-2' : ''}`}>{title}</h2> : null}
        </div>
      ) : null}

      {post.blocks.map((block, bi) => (
        <div key={bi} className="flex flex-col gap-4">
          {/* `whitespace-pre-line`: в админке текст набирают абзацами с
              переводами строк, и без этого он склеивался в одну простыню. */}
          {block.text[shown] ? (
            <p className="t-body t-muted max-w-[46rem] whitespace-pre-line">{block.text[shown]}</p>
          ) : null}

          {block.photos.length > 0 ? (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {block.photos.map((photo, pi) => {
                if (isVideo(photo.src)) {
                  return (
                    <li key={photo.src + pi} className="tile aspect-square bg-black">
                      {/* Без автозапуска: в ленте их бывает несколько, и
                          одновременно играющие ролики — это шум. */}
                      <video
                        src={photo.src}
                        controls
                        muted
                        playsInline
                        preload="metadata"
                        className="h-full w-full object-contain"
                      />
                    </li>
                  )
                }

                /* Кадры блога приходят из админки в произвольной пропорции, и
                   их нельзя оптимизировать через next/image: адрес заранее не
                   известен. `fit: contain` ставят на упаковке и схемах, где
                   обрезка съедает суть; остальное режется по квадрату. */
                const contain = photo.fit === 'contain'
                const img = (
                  // next/image здесь не применим: кадр приходит из админки,
                  // его размеры и хост заранее не известны, а оптимизатору
                  // нужны оба.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={photo.src}
                    alt={title}
                    loading="lazy"
                    className={
                      contain
                        ? 'h-full w-full object-contain'
                        : 'h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]'
                    }
                  />
                )

                return (
                  <li
                    key={photo.src + pi}
                    className={`tile aspect-square${contain ? ' bg-[var(--color-paper)]' : ''}`}
                  >
                    {/* Ссылка — на языке страницы, а не записи: с английской ленты
                        кадр вёл на русскую карточку товара (`pageHref`). */}
                    {photo.href ? (
                      <Link
                        href={pageHref(photo.href, lang, OWN_HOSTS)}
                        className="group tap block h-full w-full overflow-hidden"
                        aria-label={title || undefined}
                      >
                        {img}
                      </Link>
                    ) : (
                      img
                    )}
                  </li>
                )
              })}
            </ul>
          ) : null}
        </div>
      ))}
    </article>
  )
}
