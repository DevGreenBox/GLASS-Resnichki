import Link from 'next/link'
import { CONTENT, type Seller } from '@/lib/content'
import type { Locale } from '@/lib/i18n'

/**
 * Телефон и почта продавца из админки — там, где покупателю нужен живой
 * человек: страна, куда заказ принимает менеджер, и оплата, которую магазин
 * сверяет вручную (409 без срока по Продамусу).
 *
 * Админка не ответила и запасных контактов нет — ссылка на страницу
 * контактов: туда, где их ищут.
 */
export function SellerContacts({
  lang,
  contacts,
  className = 'mt-6',
}: {
  lang: Locale
  contacts: Pick<Seller, 'phone' | 'email'>
  className?: string
}) {
  const t = CONTENT[lang]
  const c = t.checkout
  if (!contacts.phone && !contacts.email) {
    return (
      <Link href={`/${lang}/info/contacts`} className={`lnk tap t-label inline-block ${className}`}>
        {t.footer.contacts}
      </Link>
    )
  }
  return (
    <dl className={`flex flex-col gap-4 ${className}`}>
      {contacts.phone ? (
        <div>
          <dt className="t-label t-muted">{c.phone}</dt>
          <dd className="t-nav mt-2">
            <a className="lnk" href={`tel:${contacts.phone.replace(/[^+\d]/g, '')}`} dir="ltr">
              {contacts.phone}
            </a>
          </dd>
        </div>
      ) : null}
      {contacts.email ? (
        <div>
          <dt className="t-label t-muted">{c.email}</dt>
          <dd className="t-nav mt-2">
            {/* Адрес почты — как в настройках: прописными он читается
                хуже и выглядит не тем адресом. */}
            <a className="lnk normal-case" href={`mailto:${contacts.email}`} dir="ltr">
              {contacts.email}
            </a>
          </dd>
        </div>
      ) : null}
    </dl>
  )
}
