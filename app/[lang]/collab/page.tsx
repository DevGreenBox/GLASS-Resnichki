import Link from 'next/link'
import Image from 'next/image'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { BRAND, CONTENT } from '@/lib/content'
import { LOCALES, isLocale } from '@/lib/i18n'
import { COLLAB_UI } from '@/lib/collab'
import { Header } from '@/components/site/Header'
import { Footer } from '@/components/site/Footer'
import { CollabForm } from '@/components/site/CollabForm'

/**
 * «Сотрудничество» — заявка от мастера, блогера или салона.
 *
 * Форма в левой колонке, кадр в правой и на липкой подложке: поля занимают
 * высоту, кадр при прокрутке остаётся на месте и держит страницу собранной.
 * На телефоне кадра нет вовсе — он отнимал бы первый экран у того, за чем
 * сюда пришли.
 *
 * Главное поле — Instagram, и это не случайный выбор формы. Переписку с
 * мастерами бренд ведёт там, и один ник отвечает сразу на всё: кто это,
 * что делает, какая аудитория. Остальные поля необязательны.
 */

export function generateStaticParams() {
  return LOCALES.map((lang) => ({ lang }))
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>
}): Promise<Metadata> {
  const { lang } = await params
  if (!isLocale(lang)) return {}
  const ui = COLLAB_UI[lang]
  return {
    title: ui.title,
    description: ui.lead,
    alternates: {
      canonical: `/${lang}/collab`,
      languages: Object.fromEntries(LOCALES.map((l) => [l, `/${l}/collab`])),
    },
  }
}

export default async function CollabPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()

  const t = CONTENT[lang]
  const ui = COLLAB_UI[lang]

  return (
    <>
      <Header lang={lang} />
      <main id="main" tabIndex={-1}>
        <article className="sec">
          {/* До lg — одна колонка `grid-cols-1`, то есть minmax(0, 1fr), как в
              корзине: без неё колонка росла по самому широкому содержимому, и
              на арабской витрине в 390 px форма раздвигалась до 431 px, а
              `overflow-x: hidden` у body срезал её левый край. */}
          <div className="wrap grid grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-[var(--col-gap)]">
            <div className="lg:col-span-6">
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

              <h1 className="t-h2 mt-6">{ui.title}</h1>
              <p className="t-lead t-muted mt-6 max-w-[34em]">{ui.lead}</p>

              {/* Поля уже текста: строка ввода во всю колонку выглядит как
                  место под абзац, а ждут здесь ник в пятнадцать знаков. */}
              <div className="max-w-[30rem]">
                <CollabForm lang={lang} />
              </div>
            </div>

            <div className="hidden lg:col-span-6 lg:block">
              <div className="sticky top-[calc(var(--header-h)+1.5rem)]">
                <div className="tile aspect-[4/5]">
                  <Image
                    src="/media/editorial-1.jpg"
                    alt=""
                    width={1440}
                    height={2560}
                    sizes="(max-width: 1024px) 0px, 45vw"
                    priority
                  />
                </div>
              </div>
            </div>
          </div>
        </article>
      </main>
      <Footer lang={lang} />
    </>
  )
}
