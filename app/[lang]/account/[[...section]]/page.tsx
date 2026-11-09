import Link from 'next/link'
import type { Metadata } from 'next'
import { notFound, permanentRedirect } from 'next/navigation'
import { BRAND, CONTENT } from '@/lib/content'
import { LOCALES, isLocale } from '@/lib/i18n'
import { Header } from '@/components/site/Header'
import { Footer } from '@/components/site/Footer'
import { MyOrders } from '@/components/site/Account'

/**
 * «Мои заказы» — заказы, оформленные в этом браузере (аудит E-04).
 *
 * Адрес прежний, `/account`: на него ведут значок в шапке и пункт мобильного
 * меню. Кабинета со входом, профилем, адресами и формой возврата у магазина
 * нет — это был муляж, и прежние разделы (`/account/orders`, `/addresses`,
 * `/returns`) ведут сюда же постоянной переадресацией: они могли остаться в
 * истории браузера и закладках.
 *
 * Маршрут не в sitemap: страница личная, как корзина.
 */

/** Разделы прежнего муляжа кабинета — переадресуются на «Мои заказы». */
const LEGACY = ['orders', 'addresses', 'returns']

export function generateStaticParams() {
  return LOCALES.map((lang) => ({ lang, section: [] }))
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string; section?: string[] }>
}): Promise<Metadata> {
  const { lang } = await params
  if (!isLocale(lang)) return {}
  // Личная страница: в выдаче ей нечего делать.
  return { title: CONTENT[lang].account.title, robots: { index: false, follow: false } }
}

export default async function AccountPage({
  params,
}: {
  params: Promise<{ lang: string; section?: string[] }>
}) {
  const { lang, section } = await params
  if (!isLocale(lang)) notFound()
  if (section?.length) {
    if (section.length === 1 && LEGACY.includes(section[0])) permanentRedirect(`/${lang}/account`)
    notFound()
  }

  const t = CONTENT[lang]
  const a = t.account

  return (
    <>
      <Header lang={lang} />
      <main id="main" tabIndex={-1} className="sec">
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
                {a.title}
              </li>
            </ol>
          </nav>

          <h1 className="t-h2 mt-8">{a.title}</h1>
          <p className="t-lead t-muted mt-4 max-w-xl">{a.lead}</p>

          <div className="mt-10 max-w-3xl lg:mt-14">
            <MyOrders lang={lang} />
            {/* Заказ с другого устройства здесь не виден: ключ к нему лежит в
                письме, а не в этом браузере. Строка стоит всегда — и под
                пустым списком, и под полным. */}
            <p className="t-label t-muted mt-8 max-w-xl border-t border-[var(--color-rule)] pt-6">{a.mail}</p>
            {/* Письма нет или заказ не открывается — выход к живому человеку. */}
            <Link href={`/${lang}/info/contacts`} className="lnk tap t-label mt-2 inline-block">
              {t.footer.contacts}
            </Link>
          </div>
        </div>
      </main>
      <Footer lang={lang} />
    </>
  )
}
