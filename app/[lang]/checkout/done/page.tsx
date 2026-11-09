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
 * прошла (страну знает заказ или браузер). При оплате на месте их не
 * спрашиваем: кнопки «Оплатить» там не бывает.
 * `payment=error` ставит оформление, когда заказ создан, а ссылку на оплату
 * админка не выдала: тогда сразу «не удалось открыть оплату» и повтор.
 *
 * Телефон и почта продавца — для «оплата проверяется, свяжитесь с магазином»
 * у кнопки «Оплатить», «отменён магазином», «деньги вернём» и «ключа к заказу
 * в этом браузере нет» — при любом способе оплаты; подвал зовёт тот же
 * `getSeller` (React `cache`), лишнего запроса нет. «Мы свяжемся с вами…» и
 * «ссылка сохранена в этом браузере» — внутри блока оплаты: где это неправда
 * (заказ ждёт онлайн-оплаты, отменён, ключа здесь нет), их нет (Т4, Т7).
 *
 * Без номера в адресе (Н14) — не «заказ принят»: принят ли какой-то заказ,
 * странице неизвестно. «Номер заказа не указан», «Мои заказы» (заказы этого
 * браузера) и каталог.
 */
export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string }>
  searchParams: Promise<{ number?: string }>
}): Promise<Metadata> {
  const { lang } = await params
  if (!isLocale(lang)) return {}
  const { number } = await searchParams
  const d = CONTENT[lang].checkout.done
  return {
    title: number ? d.title : d.noNumberTitle,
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
  const seller = number ? await getSeller() : null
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
            contacts={
              seller
                ? { phone: seller.phone, email: seller.email, instagram: seller.instagram, whatsapp: seller.whatsapp }
                : undefined
            }
            online={online}
          >
            <p className="t-lead mt-8 max-w-xl">{d.lead}</p>
          </DonePayment>
        ) : (
          <>
            <h1 className="t-h2">{d.noNumberTitle}</h1>
            <p className="t-lead mt-8 max-w-xl">{d.noNumber}</p>
          </>
        )}

        <div className="mt-10 flex flex-wrap gap-4">
          {number ? (
            <Link href={`/${lang}/orders/${encodeURIComponent(number)}`} className="btn">
              {d.track}
            </Link>
          ) : (
            <Link href={`/${lang}/account`} className="btn">
              {t.account.title}
            </Link>
          )}
          <Link href={`/${lang}/catalog`} className="btn btn-ghost">
            {d.toShop}
          </Link>
        </div>
      </main>
      <Footer lang={lang} />
    </>
  )
}
