import { notFound } from 'next/navigation'
import { getCatalog, pageRetryAt, shortenForGaps } from '@/lib/admik-catalog'
import { CONTENT } from '@/lib/content'
import { LOCALES, isLocale } from '@/lib/i18n'
import { Header } from '@/components/site/Header'
import { Footer } from '@/components/site/Footer'
import { FavoritesView } from '@/components/site/FavoritesView'

export function generateStaticParams() {
  return LOCALES.map((lang) => ({ lang }))
}

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params
  if (!isLocale(lang)) return {}
  return {
    title: CONTENT[lang].favorites.title,
    // Список личный и у каждого свой: в выдаче ему делать нечего — как и корзине.
    alternates: { canonical: `/${lang}/favorites` },
    robots: { index: false, follow: true },
  }
}

export default async function FavoritesPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  // Каталог — из макета (React `cache`: второго запроса нет). Дыра в нём
  // видна здесь же — строки без товара: срок страницы короче (пачка 9а+).
  const catalog = await getCatalog(lang)
  await shortenForGaps(catalog)
  return (
    <>
      <Header lang={lang} />
      <main id="main" tabIndex={-1}>
        {/* Когда истекает срок этой копии — отсчёт на «Обновить» у отметок,
            чьи карточки не загрузились (9а4). */}
        <FavoritesView lang={lang} retryAt={pageRetryAt(catalog)} />
      </main>
      <Footer lang={lang} />
    </>
  )
}
