import { notFound } from 'next/navigation'
import { CONTENT } from '@/lib/content'
import { isLocale } from '@/lib/i18n'
import { Header } from '@/components/site/Header'
import { Footer } from '@/components/site/Footer'
import { CartView } from '@/components/site/CartView'

/*
  Динамическая, как оформление (пачка 9а++). Корзина целиком живёт в браузере,
  а с сервера ей нужен только каталог из макета — и он должен быть свежим,
  когда часть корзины не загрузилась: «Обновить страницу» перезагружает её, и
  ISR-копия отдавала бы тот же неполный каталог ещё 15–60 с — кнопка
  выглядела бы мёртвой. Каталог при этом берётся из памяти процесса, мимо
  кэша данных Next (lib/admik-catalog, пачка 9а8): прочитанное админку не
  спрашивает, а протухшее обновляется в фоне, и заход этого не ждёт.
*/
export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params
  if (!isLocale(lang)) return {}
  return {
    title: CONTENT[lang].cart.title,
    // Без своей canonical корзина наследовала главную из макета и склеивалась
    // с ней в индексе. Индексировать её незачем — отсюда и noindex.
    alternates: { canonical: `/${lang}/cart` },
    robots: { index: false, follow: true },
  }
}

export default async function CartPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  return (
    <>
      <Header lang={lang} />
      <main id="main" tabIndex={-1}>
        <CartView lang={lang} />
      </main>
      <Footer lang={lang} />
    </>
  )
}
