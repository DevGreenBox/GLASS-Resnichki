'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CONTENT, type Seller } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import type { QuoteLine } from '@/lib/checkout'
import { reorderLines, type CancelKind } from '@/lib/checkout-pay'
import { useCatalog } from '@/components/CatalogProvider'
import { useStore } from '@/components/StoreProvider'
import { SellerContacts } from '@/components/site/SellerContacts'

/**
 * Отменённый заказ: что с деньгами и «Оформить заново».
 *
 * Что сказать, решает оплата и способ (lib/checkout-pay, `cancelKind`):
 *   • онлайн-заказ без денег (автоотмена админки через два часа, docs/21 §2) —
 *     «Заказ отменён: оплата не поступила», резерв и промокод возвращены;
 *   • деньги пришли, а заказ отменён (Продамус, возврат руками магазина) —
 *     «деньги вернём» и контакты магазина: если не пришли, спросить есть кого;
 *   • возврат отмечен — «деньги возвращены»;
 *   • заказ без онлайн-оплаты — просто «Заказ отменён»;
 *   • заказ возвращён (`status: refunded`) — «Заказ возвращён» и, как у
 *     отмены, «деньги возвращены» или, пока деньги у магазина, «деньги вернём»
 *     с контактами.
 * Раньше «оплата не поступила» стояло у любой отмены — и у оплаченного
 * заказа, и у заказа «счётом», которого онлайн никто не оплачивал.
 *
 * «Оформить заново» кладёт позиции заказа обратно в корзину — по артикулам,
 * через каталог витрины (`reorderLines`), — и ведёт в корзину: проверить
 * состав и оформить. Ни одна позиция в каталоге не нашлась (снята с продажи,
 * каталог не прочитан) — вместо кнопки каталог.
 */
export function OrderCancelled({
  lang,
  kind,
  items,
  contacts = { phone: null, email: null },
}: {
  lang: Locale
  kind: CancelKind
  items: QuoteLine[]
  /** Телефон и почта магазина — к «деньги вернём»; нет — ссылка на контакты. */
  contacts?: Pick<Seller, 'phone' | 'email'>
}) {
  const t = CONTENT[lang]
  const p = t.checkout.pay
  const router = useRouter()
  const { products } = useCatalog()
  const { cart, add } = useStore()
  const back = reorderLines(items, products, cart)
  const text = {
    unpaid: p.cancelled,
    refund: p.cancelledRefund,
    refunded: p.cancelledRefunded,
    closed: p.cancelledPlain,
    returnRefund: p.returnRefund,
    returnRefunded: p.returnRefunded,
  }[kind]

  return (
    <div className="max-w-xl">
      <p className="t-lead">{text}</p>
      {kind === 'unpaid' ? <p className="t-label t-muted mt-3">{p.cancelledNote}</p> : null}
      {kind === 'refund' || kind === 'returnRefund' ? <SellerContacts lang={lang} contacts={contacts} /> : null}
      {back.found > 0 ? (
        <button
          type="button"
          className="btn btn-wide mt-6"
          onClick={() => {
            for (const line of back.add) add(line.id, line.variant, line.qty)
            router.push(`/${lang}/cart`)
          }}
        >
          {p.reorder}
        </button>
      ) : (
        <Link href={`/${lang}/catalog`} className="btn btn-wide mt-6">
          {t.cart.toShop}
        </Link>
      )}
    </div>
  )
}
