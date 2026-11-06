import { CONTENT, type Seller } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import { SellerContacts } from '@/components/site/SellerContacts'

/**
 * Оплата на проверке у магазина (`paymentUnderReview`, docs/21 §2, Н1):
 * деньги пришли, но не сошлись (сумма, валюта) и ждут решения магазина.
 *
 * Без кнопки «Оплатить» и без опроса «статус обновится сам»: вторую ссылку
 * админка не выдаст (409), а сам статус не сдвинется, пока магазин не решит.
 * Раньше заказ «ждал оплаты» с кнопкой — и покупательница платила второй раз.
 * Здесь — «повторно платить не нужно», контакты магазина и «Проверить
 * статус»: перечитать заказ, когда магазин скажет, что решил.
 */
export function OrderReview({
  lang,
  contacts = { phone: null, email: null },
  onCheck,
}: {
  lang: Locale
  contacts?: Pick<Seller, 'phone' | 'email'>
  /** Перечитать заказ. */
  onCheck: () => void
}) {
  const p = CONTENT[lang].checkout.pay
  return (
    <div className="max-w-xl">
      <p className="t-lead" role="status">
        {p.review}
      </p>
      <SellerContacts lang={lang} contacts={contacts} />
      <button type="button" className="btn btn-ghost btn-wide mt-6" onClick={onCheck}>
        {p.check}
      </button>
    </div>
  )
}
