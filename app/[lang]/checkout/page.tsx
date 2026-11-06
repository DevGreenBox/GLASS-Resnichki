import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { CONTENT } from '@/lib/content'
import { isLocale } from '@/lib/i18n'
import { Header } from '@/components/site/Header'
import { Footer } from '@/components/site/Footer'
import { CheckoutView } from '@/components/site/CheckoutView'
import { isOnlinePayment, paymentMethod } from '@/lib/admik'
import { getCountryOptions, getCountryProviders } from '@/lib/admik-payments'
import { getSeller } from '@/lib/admik-seller'
import { NO_COUNTRY_PROVIDERS } from '@/lib/checkout'
import { NO_COUNTRY_OPTIONS } from '@/lib/pay-options'

/*
  Способ оплаты задаёт окружение сервера (ADMIK_PAYMENT_METHOD), а у [lang]
  есть generateStaticParams — без этого страница собралась бы статикой, и
  способ оплаты вшился бы тем, что был в окружении СБОРКИ. Переключение на
  оплату картой тогда требовало бы пересборки, а не перезапуска.

  Список способов онлайн-оплаты (Т-Банк, Продамус) — из админки, под минутной
  памятью процесса (lib/admik-payments), как и варианты оплаты в рублях и
  валюте (пачка 11): пока список свеж, открытие
  оформления не стоит админке запроса, а после срока — одно обновление на
  страну, сколько бы просмотров ни пришло разом. Списки — по каждой стране,
  где заказ оформляется на сайте: страну покупатель выбирает здесь же, в браузере.
*/
export const dynamic = 'force-dynamic'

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
  const online = isOnlinePayment(paymentMethod())
  // При оплате на месте выбирать нечего — и спрашивать админку незачем.
  // Варианты оплаты в рублях и валюте (пачка 11) — под той же минутной памятью.
  const [providers, options] = online
    ? await Promise.all([getCountryProviders(), getCountryOptions()])
    : [NO_COUNTRY_PROVIDERS, NO_COUNTRY_OPTIONS]
  // Контакты продавца — для стран, куда заказ пока принимает менеджер. Подвал
  // зовёт тот же `getSeller` (React `cache`), лишнего запроса в админку нет.
  // В браузер уходят только телефон и почта: пропсы клиентского компонента
  // видны в разметке страницы целиком.
  const seller = await getSeller()
  return (
    <>
      <Header lang={lang} />
      <main id="main" tabIndex={-1}>
        <CheckoutView
          lang={lang}
          online={online}
          providers={providers}
          options={options}
          contacts={{ phone: seller.phone, email: seller.email, instagram: seller.instagram, whatsapp: seller.whatsapp }}
        />
      </main>
      <Footer lang={lang} />
    </>
  )
}
