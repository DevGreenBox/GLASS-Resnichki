'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CONTENT, type ShopContacts } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import type { QuoteLine } from '@/lib/checkout'
import { reorderLines } from '@/lib/checkout-pay'
import { closedOffers, type ClosedKind } from '@/lib/order-facts'
import { useCatalog } from '@/components/CatalogProvider'
import { useStore } from '@/components/StoreProvider'
import { SellerContacts } from '@/components/site/SellerContacts'

/**
 * Отменённый заказ: что с деньгами и «Оформить заново».
 *
 * Что сказать, решают поздние деньги, оплата и причина отмены
 * (lib/order-facts, `orderSituation`):
 *   • автоотмена (онлайн-оплата не поступила за срок, docs/21 §2) — «Заказ
 *     отменён: оплата не поступила», резерв и промокод возвращены;
 *   • отменил магазин (`cancelReason: shop`, Н10) — «отменён магазином» и
 *     контакты; причина неизвестна или заказ без онлайн-оплаты — «Заказ отменён»;
 *   • деньги пришли, а заказ отменён (Продамус, возврат руками магазина) —
 *     «деньги вернём» и контакты магазина: если не пришли, спросить есть кого;
 *   • возврат отмечен — «деньги возвращены»;
 *   • заказ возвращён (`status: refunded`) — «Заказ возвращён» и, как у
 *     отмены, «деньги возвращены» или, пока деньги у магазина, «деньги вернём»
 *     с контактами;
 *   • деньги пришли уже после отмены (`latePayment`, Т1) — «вернём» с
 *     контактами, «вернули» или «учтены в новом заказе» с контактами. Пока
 *     деньги у магазина, «Оформить заново» нет: так платили второй раз.
 * Раньше «оплата не поступила» стояло у любой отмены — и у оплаченного
 * заказа, и у заказа «счётом», которого онлайн никто не оплачивал, и у
 * отменённого магазином, и у оплаченного уже после отмены.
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
  kind: ClosedKind
  items: QuoteLine[]
  /** Телефон и почта магазина — к «деньги вернём»; нет — ссылка на контакты. */
  contacts?: ShopContacts
}) {
  const t = CONTENT[lang]
  const p = t.checkout.pay
  const router = useRouter()
  const { products } = useCatalog()
  const { cart, add } = useStore()
  const back = reorderLines(items, products, cart)
  const offers = closedOffers(kind)
  const text: Record<ClosedKind, string> = {
    unpaid: p.cancelled,
    shop: p.cancelledShop,
    plain: p.cancelledPlain,
    refund: p.cancelledRefund,
    refunded: p.cancelledRefunded,
    returnRefund: p.returnRefund,
    returnRefunded: p.returnRefunded,
    lateRefund: p.lateRefund,
    lateRefunded: p.lateRefunded,
    lateKept: p.lateKept,
  }

  return (
    <div className="max-w-xl">
      <p className="t-lead">{text[kind]}</p>
      {offers.note ? <p className="t-label t-muted mt-3">{p.cancelledNote}</p> : null}
      {offers.contacts ? <SellerContacts lang={lang} contacts={contacts} /> : null}
      {!offers.reorder ? null : back.found > 0 ? (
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
      {/* Контактов в блоке нет, а вопрос есть («оплачивала же», «почему отменён») —
          выход к живому человеку одной строкой, а не только в подвале. */}
      {offers.contacts ? null : (
        <div className="mt-4">
          <Link href={`/${lang}/info/contacts`} className="lnk tap t-label">
            {t.footer.contacts}
          </Link>
        </div>
      )}
    </div>
  )
}
