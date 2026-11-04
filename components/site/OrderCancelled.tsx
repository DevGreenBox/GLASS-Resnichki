'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CONTENT } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import type { QuoteLine } from '@/lib/checkout'
import { reorderLines } from '@/lib/checkout-pay'
import { useCatalog } from '@/components/CatalogProvider'
import { useStore } from '@/components/StoreProvider'

/**
 * «Заказ отменён: оплата не поступила» и «Оформить заново».
 *
 * Неоплаченный онлайн-заказ админка с 04.11.2026 отменяет сама — через два
 * часа после создания или последней ссылки на оплату (docs/21 §2): резерв
 * товара и промокод возвращаются, оплатить заказ уже нельзя. Раньше «заказ
 * принят» в этом случае ждал банк и опрашивал закрытый заказ, а страница
 * заказа показывала голое «Отменён» без пути дальше.
 *
 * «Оформить заново» кладёт позиции заказа обратно в корзину — по артикулам,
 * через каталог витрины (`reorderLines`), — и ведёт в корзину: проверить
 * состав и оформить. Ни одна позиция в каталоге не нашлась (снята с продажи,
 * каталог не прочитан) — вместо кнопки каталог.
 */
export function OrderCancelled({ lang, items }: { lang: Locale; items: QuoteLine[] }) {
  const t = CONTENT[lang]
  const p = t.checkout.pay
  const router = useRouter()
  const { products } = useCatalog()
  const { cart, add } = useStore()
  const back = reorderLines(items, products, cart)

  return (
    <div className="max-w-xl">
      <p className="t-lead">{p.cancelled}</p>
      <p className="t-label t-muted mt-3">{p.cancelledNote}</p>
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
