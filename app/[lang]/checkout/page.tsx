import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { CONTENT } from '@/lib/content'
import { isLocale } from '@/lib/i18n'
import { Header } from '@/components/site/Header'
import { Footer } from '@/components/site/Footer'
import { CheckoutView } from '@/components/site/CheckoutView'

/**
 * Оформление заказа.
 *
 * Статических параметров у страницы нет намеренно: её содержимое целиком
 * зависит от корзины в браузере и от расчёта, который возвращает админка.
 * В карту сайта и в индекс она не попадает — как корзина и кабинет.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>
}): Promise<Metadata> {
  const { lang } = await params
  if (!isLocale(lang)) return {}
  return {
    title: CONTENT[lang].checkout.title,
    alternates: { canonical: `/${lang}/checkout` },
    robots: { index: false, follow: true },
  }
}

export default async function CheckoutPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  return (
    <>
      <Header lang={lang} />
      <main id="main" tabIndex={-1}>
        <CheckoutView lang={lang} />
      </main>
      <Footer lang={lang} />
    </>
  )
}
