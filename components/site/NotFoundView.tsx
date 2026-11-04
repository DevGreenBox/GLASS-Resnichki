'use client'

import Link from 'next/link'
import { useParams } from 'next/navigation'
import { CONTENT } from '@/lib/content'
import { DEFAULT_LOCALE, isLocale, type Locale } from '@/lib/i18n'
import { Header } from '@/components/site/Header'

/**
 * Тело 404 внутри витрины — на языке адреса (аудит E-11).
 *
 * `not-found.tsx` параметров не получает, и раньше страница брала язык по
 * умолчанию: на `/ar/product/снятый-товар` покупатель из ОАЭ видел русскую
 * 404 со ссылками на /ru. Клиентский компонент берёт язык из параметров
 * маршрута (`useParams`) — тех же, по которым языковой макет выбрал `<html
 * lang>`, — и на сервере, и в браузере одинаково.
 *
 * Подвал серверный (контакты из админки), поэтому приходит готовым на каждом
 * языке (`footers`), а здесь выбирается свой.
 */
export function NotFoundView({ footers }: { footers: Record<Locale, React.ReactNode> }) {
  const params = useParams<{ lang?: string }>()
  const raw = typeof params?.lang === 'string' ? params.lang : ''
  const lang = isLocale(raw) ? raw : DEFAULT_LOCALE
  const t = CONTENT[lang]

  return (
    <>
      <Header lang={lang} />
      <main id="main" tabIndex={-1}>
        <section className="wrap sec-tall">
          <p className="t-hero">404</p>
          <h1 className="t-h2 mt-6">{t.notFound.title}</h1>
          <p className="t-lead t-muted mt-4">{t.notFound.note}</p>
          <div className="mt-10 flex flex-wrap gap-4">
            <Link href={`/${lang}/catalog`} className="btn">
              {t.notFound.cta}
            </Link>
            <Link href={`/${lang}`} className="btn btn-ghost">
              {t.notFound.home}
            </Link>
          </div>
        </section>
      </main>
      {footers[lang]}
    </>
  )
}
