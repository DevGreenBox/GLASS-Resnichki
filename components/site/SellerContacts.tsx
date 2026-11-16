import Link from 'next/link'
import { CONTENT, type ShopContacts } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import { withMessage } from '@/lib/seller-links'

/**
 * Телефон и почта продавца из админки — там, где покупателю нужен живой
 * человек: страна, куда заказ принимает менеджер, оплата, которую магазин
 * сверяет вручную (409 без срока по Продамусу), «нет в наличии», «отменён
 * магазином», «заказ не найден».
 *
 * Где есть — ещё WhatsApp, Telegram, Instagram и ВКонтакте из «Соцсетей» админки
 * (lib/seller-links, пачки 10г и 16): покупательница из ОАЭ или Турции пишет в
 * мессенджер, а не на почту. `subject` — о чём пишут («Нет в наличии: …»):
 * тема письма и готовый текст сообщения WhatsApp, чтобы менеджеру не
 * переспрашивать.
 *
 * Админка не ответила и запасных контактов нет — ссылка на страницу
 * контактов: туда, где их ищут.
 */
export function SellerContacts({
  lang,
  contacts,
  subject,
  className = 'mt-6',
}: {
  lang: Locale
  contacts: ShopContacts
  subject?: string
  className?: string
}) {
  const t = CONTENT[lang]
  const c = t.checkout
  const { phone, email, whatsapp, instagram, telegram, vk } = contacts
  if (!phone && !email && !whatsapp && !instagram && !telegram && !vk) {
    return (
      <Link href={`/${lang}/info/contacts`} className={`lnk tap t-label inline-block ${className}`}>
        {t.footer.contacts}
      </Link>
    )
  }
  return (
    <dl className={`flex flex-col gap-4 ${className}`}>
      {phone ? (
        <div>
          <dt className="t-label t-muted">{c.phone}</dt>
          <dd className="t-nav mt-2">
            <a className="lnk" href={`tel:${phone.replace(/[^+\d]/g, '')}`} dir="ltr">
              {phone}
            </a>
          </dd>
        </div>
      ) : null}
      {email ? (
        <div>
          <dt className="t-label t-muted">{c.email}</dt>
          <dd className="t-nav mt-2">
            {/* Адрес почты — как в настройках: прописными он читается
                хуже и выглядит не тем адресом. */}
            <a
              className="lnk normal-case"
              href={`mailto:${email}${subject ? `?subject=${encodeURIComponent(subject)}` : ''}`}
              dir="ltr"
            >
              {email}
            </a>
          </dd>
        </div>
      ) : null}
      {/* Названия площадок не переводятся; адрес — из админки, проверен
          (lib/seller-links): только http(s) на хосте площадки. */}
      {whatsapp ? (
        <div>
          <dt className="t-label t-muted">WhatsApp</dt>
          <dd className="t-nav mt-2">
            <a
              className="lnk"
              href={subject ? withMessage(whatsapp.href, subject) : whatsapp.href}
              target="_blank"
              rel="noopener noreferrer"
              dir="ltr"
            >
              {whatsapp.label}
            </a>
          </dd>
        </div>
      ) : null}
      {telegram ? (
        <div>
          <dt className="t-label t-muted">Telegram</dt>
          <dd className="t-nav mt-2">
            <a className="lnk normal-case" href={telegram.href} target="_blank" rel="noopener noreferrer" dir="ltr">
              {telegram.label}
            </a>
          </dd>
        </div>
      ) : null}
      {instagram ? (
        <div>
          <dt className="t-label t-muted">Instagram</dt>
          <dd className="t-nav mt-2">
            <a className="lnk normal-case" href={instagram.href} target="_blank" rel="noopener noreferrer" dir="ltr">
              {instagram.label}
            </a>
          </dd>
        </div>
      ) : null}
      {vk ? (
        <div>
          <dt className="t-label t-muted">VK</dt>
          <dd className="t-nav mt-2">
            <a className="lnk normal-case" href={vk.href} target="_blank" rel="noopener noreferrer" dir="ltr">
              {vk.label}
            </a>
          </dd>
        </div>
      ) : null}
    </dl>
  )
}
