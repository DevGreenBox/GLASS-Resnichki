import Link from 'next/link'
import Image from 'next/image'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { BRAND, CONTENT } from '@/lib/content'
import { LOCALES, isLocale } from '@/lib/i18n'
import { CHOSEN_UI } from '@/lib/chosen'
import { Header } from '@/components/site/Header'
import { Footer } from '@/components/site/Footer'

/**
 * «Нас выбирают» — страница доверия.
 *
 * Пучковые ресницы покупают с оглядкой: на маркетплейсах их продают без имени
 * и без гарантий, и первый вопрос у мастера — «а это вообще кто». Ответ
 * требует места, которого нет ни в карточке товара, ни в «о бренде»: там
 * рассказ о продукте, а здесь перечень того, кто уже проверил бренд за
 * покупателя — сети, артисты, регистрация знака.
 *
 * Четыре чёрных и белых полосы по очереди: манифест на чернилах, доводы на
 * бумаге, цитата основателя снова на чернилах, действие на бумаге. Ритм
 * заменяет здесь заголовки разделов — каждая смена фона и есть разделитель.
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
  const ui = CHOSEN_UI[lang]
  return {
    title: ui.title,
    description: ui.lead,
    alternates: {
      canonical: `/${lang}/chosen`,
      languages: Object.fromEntries(LOCALES.map((l) => [l, `/${l}/chosen`])),
    },
  }
}

export default async function ChosenPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()

  const t = CONTENT[lang]
  const ui = CHOSEN_UI[lang]

  return (
    <>
      <Header lang={lang} />
      <main id="main" tabIndex={-1}>
        <section className="sec">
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

            {/* Заголовок и вступление в разных колонках: строка в полную
                ширину на 1440 даёт 180 знаков — вдвое больше читаемого. */}
            <div className="mt-8 grid gap-6 lg:grid-cols-12 lg:gap-[var(--col-gap)]">
              <h1 className="t-h2 lg:col-span-5">{ui.title}</h1>
              <p className="t-lead t-muted lg:col-span-6 lg:col-start-7">{ui.lead}</p>
            </div>
          </div>
        </section>

        {/* ─── Манифест ───────────────────────────────────────────────────
            Одна фраза на чёрном во всю полосу. Кегль задан через clamp, а не
            классом: `t-h1` на арабском переносит фразу на четыре строки и
            выше кадра рядом, а `t-h3` теряется в такой плоскости. */}
        <section className="on-ink sec-tall">
          <div className="wrap grid items-center gap-10 lg:grid-cols-12 lg:gap-[var(--col-gap)]">
            <div className="lg:col-span-6">
              <p className="t-h2" style={{ fontSize: 'clamp(1.25rem, 3vw, 2.5rem)' }}>
                {ui.manifesto}
              </p>
            </div>
            <div className="lg:col-span-5 lg:col-start-8">
              <div className="tile aspect-[4/5]">
                <Image
                  src="/media/chosen-brand.jpg"
                  alt=""
                  width={1200}
                  height={2310}
                  sizes="(max-width: 1024px) 100vw, 40vw"
                />
              </div>
            </div>
          </div>
        </section>

        {/* ─── Доводы и цифры ─────────────────────────────────────────────
            Список определений, а не карточки: это пары «утверждение —
            подтверждение», и `dl` говорит об этом и экранному диктору. */}
        <section className="sec-tall">
          <div className="wrap">
            <dl>
              {ui.points.map((p) => (
                <div
                  key={p.term}
                  className="grid gap-2 border-t border-[var(--color-rule)] py-8 sm:grid-cols-12 sm:gap-x-[var(--col-gap)] sm:py-10"
                >
                  <dt className="t-h3 sm:col-span-5">{p.term}</dt>
                  <dd className="t-lead t-muted sm:col-span-6 sm:col-start-7">{p.body}</dd>
                </div>
              ))}
            </dl>

            <div className="mt-14 border-t border-[var(--color-rule)] pt-8 sm:mt-16">
              <p className="t-label t-muted">{ui.statsLabel}</p>
              <ul className="mt-6 grid gap-x-[var(--col-gap)] gap-y-8 sm:grid-cols-3">
                {ui.stats.map((s) => (
                  <li key={s.label} className="flex items-baseline gap-4">
                    {/* Цифра и подпись по одной базовой линии: иначе подпись
                        висит посередине высоты числа и к нему не привязана. */}
                    <span className="t-hero" style={{ fontSize: 'clamp(2.25rem, 4vw, 3.25rem)' }}>
                      {s.mark}
                    </span>
                    <span className="t-label t-muted">{s.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* ─── Цитата основателя ──────────────────────────────────────────
            Кадр слева, цитата справа — зеркально манифесту: две чёрные полосы
            с одинаковой раскладкой читались бы как одна длинная. */}
        <section className="on-ink sec-tall">
          <div className="wrap grid items-center gap-10 lg:grid-cols-12 lg:gap-[var(--col-gap)]">
            <div className="lg:col-span-5">
              <div className="tile aspect-[4/5]">
                <Image
                  src="/media/chosen-founder.jpg"
                  alt={ui.quoteAuthor}
                  width={500}
                  height={751}
                  sizes="(max-width: 1024px) 100vw, 40vw"
                />
              </div>
            </div>
            <figure className="lg:col-span-6 lg:col-start-7">
              {/* Светлое начертание в кегле заголовка: цитата — это речь, а
                  жирный набор превращает её в лозунг. */}
              <blockquote className="t-h3" style={{ fontWeight: 400 }}>
                «{ui.quote}»
              </blockquote>
              <figcaption className="t-label t-muted mt-8">{ui.quoteAuthor}</figcaption>
            </figure>
          </div>
        </section>

        {/* ─── Действие ───────────────────────────────────────────────────
            Две кнопки, и порядок у них не случайный: страницу дочитывают до
            конца те, кто проверял бренд перед работой с ним, а не перед
            покупкой одной пачки. Поэтому «хочу сотрудничать» — главная. */}
        <section className="sec-tall border-t border-[var(--color-rule)]">
          <div className="wrap">
            <p className="t-hero">{ui.ctaTitle}</p>
            <div className="mt-10 flex flex-wrap gap-4">
              <Link href={`/${lang}/collab`} className="btn btn-wide">
                {ui.ctaCollab}
              </Link>
              <Link href={`/${lang}/catalog`} className="btn btn-ghost btn-wide">
                {ui.ctaLabel}
              </Link>
            </div>
          </div>
        </section>
      </main>
      <Footer lang={lang} />
    </>
  )
}
