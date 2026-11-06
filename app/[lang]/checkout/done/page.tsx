import Link from 'next/link'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { CONTENT } from '@/lib/content'
import { isLocale } from '@/lib/i18n'
import { Header } from '@/components/site/Header'
import { Footer } from '@/components/site/Footer'
import { DonePayment } from '@/components/site/DonePayment'
import { isOnlinePayment, paymentMethod } from '@/lib/admik'
import { getCountryOptions, getCountryProviders } from '@/lib/admik-payments'
import { getSeller } from '@/lib/admik-seller'
import { NO_COUNTRY_PROVIDERS } from '@/lib/checkout'
import { NO_COUNTRY_OPTIONS } from '@/lib/pay-options'
import { paymentFlag } from '@/lib/checkout-pay'

/**
 * «Заказ принят».
 *
 * Номер приходит параметром адреса, а ключ доступа к заказу — нет: он уже
 * лежит в браузере (см. `lib/orders-store.ts`) и в ссылке из письма. В адресе
 * этой страницы ключу не место — она открыта в истории браузера и попадает в
 * журналы, а заказ по ключу открывается без всякой проверки.
 *
 * Страница серверная: кроме номера, ей нужны только списки способов
 * онлайн-оплаты по странам — для выбора у кнопки «Оплатить», если оплата не
 * прошла (страну заказа помнит браузер). При оплате на месте их не
 * спрашиваем: кнопки «Оплатить» там не бывает.
 * `payment=error` ставит оформление, когда заказ создан, а ссылку на оплату
 * админка не выдала: тогда сразу «не удалось открыть оплату» и повтор.
 *
 * Телефон и почта продавца — для «оплата проверяется, свяжитесь с магазином»
 * у кнопки «Оплатить»; подвал зовёт тот же `getSeller` (React `cache`), лишнего
 * запроса нет. «Мы свяжемся с вами…» — внутри блока оплаты: у заказа, который
 * админка отменила без оплаты, этого обещания нет.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>
}): Promise<Metadata> {
  const { lang } = await params
  if (!isLocale(lang)) return {}
  return {
    title: CONTENT[lang].checkout.done.title,
    robots: { index: false, follow: false },
  }
}

export default async function CheckoutDonePage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string }>
  searchParams: Promise<{ number?: string; payment?: string }>
}) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  const { number, payment } = await searchParams
  const online = isOnlinePayment(paymentMethod())
  // Варианты оплаты в рублях и валюте (пачка 11) — для «Оплатить заново».
  const [providers, options] =
    number && online
      ? await Promise.all([getCountryProviders(), getCountryOptions()])
      : [NO_COUNTRY_PROVIDERS, NO_COUNTRY_OPTIONS]
  const seller = number && online ? await getSeller() : null
  const t = CONTENT[lang]
  const d = t.checkout.done

  return (
    <>
      <Header lang={lang} />
      <main id="main" tabIndex={-1} className="wrap sec-tall">
        {/* Итог онлайн-оплаты: сюда банк возвращает покупателя после формы.
            Заголовок и номер — внутри: у отменённого заказа заголовок другой,
            а статус заказа знает только браузер. */}
        {number ? (
          <DonePayment
            lang={lang}
            number={number}
            providers={providers}
            options={options}
            flag={paymentFlag(payment)}
            contacts={seller ? { phone: seller.phone, email: seller.email } : undefined}
          >
            <p className="t-lead mt-8 max-w-xl">{d.lead}</p>
          </DonePayment>
        ) : (
          <>
            <h1 className="t-h2">{d.title}</h1>
            <p className="t-lead mt-8 max-w-xl">{d.lead}</p>
          </>
        )}
        <p className="t-label t-muted mt-4 max-w-xl">{d.note}</p>

        <div className="mt-10 flex flex-wrap gap-4">
          {number ? (
            <Link href={`/${lang}/orders/${encodeURIComponent(number)}`} className="btn">
              {d.track}
            </Link>
          ) : null}
          <Link href={`/${lang}/catalog`} className={number ? 'btn btn-ghost' : 'btn'}>
            {d.toShop}
          </Link>
        </div>
      </main>
      <Footer lang={lang} />
    </>
  )
}
