import { CONTENT, type ShopContacts } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import type { OrderState } from '@/lib/checkout'
import { deliveryTroubleText } from '@/lib/order-facts'
import { SellerContacts } from '@/components/site/SellerContacts'

/**
 * Посылка возвращается или отправка отменена, а заказ открыт: что делать — словами,
 * контакты сразу. Один блок на страницу заказа и «Заказ принят»: на обеих рядом с ним
 * нет кнопки «Оплатить» (`deliveryTrouble`), платить за то, что сейчас никто не повезёт,
 * нельзя.
 */
export function DeliveryTrouble({
  lang,
  order,
  number,
  contacts,
}: {
  lang: Locale
  order: Pick<OrderState, 'status' | 'deliveryStatus' | 'paymentStatus' | 'paymentMethod'>
  number: string
  contacts?: ShopContacts | null
}) {
  const text = deliveryTroubleText(order)
  if (!text) return null
  const s = CONTENT[lang].checkout.status
  return (
    <div className="mt-8 max-w-xl" role="status">
      <p className="t-lead">{s[text]}</p>
      <SellerContacts
        lang={lang}
        contacts={contacts ?? { phone: null, email: null }}
        subject={`${s.title} ${number}`}
        className="mt-4"
      />
    </div>
  )
}
