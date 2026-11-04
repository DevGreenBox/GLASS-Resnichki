import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { CONTENT } from '@/lib/content'
import { isLocale } from '@/lib/i18n'
import { Header } from '@/components/site/Header'
import { Footer } from '@/components/site/Footer'
import { OrderStatusView } from '@/components/site/OrderStatusView'
import { isOnlinePayment, paymentMethod } from '@/lib/admik'
import { getCountryProviders } from '@/lib/admik-payments'
import { NO_COUNTRY_PROVIDERS } from '@/lib/checkout'

/**
 * Статус заказа: `/<язык>/orders/<номер>`.
 *
 * Адрес выбран не нами: ровно по нему админка ставит ссылку в письме
 * покупателю (`lib/orders/order-mail.ts`, конвенция платформы — docs/21 §7).
 * Письмо шлёт адрес без языкового префикса, поэтому рядом живёт `app/orders`,
 * который доводит покупателя до этой страницы.
 *
 * Ключ доступа приходит параметром `?token=` и в метаданные не попадает: в
 * заголовке окна и в карточке ссылки стоит только номер. Читает его
 * клиентская часть — она же убирает его из адресной строки.
 *
 * Список способов онлайн-оплаты сервер берёт заранее (под минутным кэшем,
 * lib/admik-payments): кнопка «Оплатить» даёт выбрать способ сразу, без
 * второго запроса из браузера и без выбора, появляющегося через секунду.
 * Списки — по странам: страну заказа помнит только браузер, и кнопка берёт
 * список своей страны сама. Магазин принимает оплату при получении — кнопки
 * нет, и список не нужен.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string; number: string }>
}): Promise<Metadata> {
  const { lang, number } = await params
  if (!isLocale(lang)) return {}
  return {
    title: `${CONTENT[lang].checkout.status.title} ${number}`,
    // Личная страница: в выдаче ей нечего делать, и переходить по ссылкам с
    // неё поисковику тоже незачем.
    robots: { index: false, follow: false },
  }
}

export default async function OrderPage({
  params,
}: {
  params: Promise<{ lang: string; number: string }>
}) {
  const { lang, number } = await params
  if (!isLocale(lang)) notFound()
  const providers = isOnlinePayment(paymentMethod()) ? await getCountryProviders() : NO_COUNTRY_PROVIDERS

  return (
    <>
      <Header lang={lang} />
      <main id="main" tabIndex={-1}>
        {/* Границу ожидания требует сам Next: клиентская часть читает параметры
            адреса, и до гидратации их значение неизвестно. */}
        <Suspense fallback={<div className="wrap sec" style={{ minHeight: '40vh' }} />}>
          <OrderStatusView lang={lang} number={number} providers={providers} />
        </Suspense>
      </main>
      <Footer lang={lang} />
    </>
  )
}
