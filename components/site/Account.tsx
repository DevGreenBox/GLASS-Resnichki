'use client'

import Link from 'next/link'
import { useState } from 'react'
import { CONTENT } from '@/lib/content'
import { INTL_LOCALE, type Locale } from '@/lib/i18n'
import { browserOrders, type SavedOrder } from '@/lib/orders-store'
import { useStore } from '@/components/StoreProvider'

/**
 * «Мои заказы» — заказы, оформленные в этом браузере.
 *
 * Кабинета со входом у магазина нет (линия платформы без кабинета): заказ
 * оформляется гостем, и открывает его ключ доступа — из письма или из
 * хранилища браузера (lib/orders-store). Раньше на этом месте стоял муляж:
 * любой пароль «входил», заказы и адреса были выдуманными, а кнопки ничего не
 * делали (аудит E-04). Теперь здесь ровно то, что витрина знает наверняка, —
 * номера заказов этого браузера со ссылками на их страницы. Статус, оплата и
 * трек — там: страница заказа спрашивает их у админки по ключу.
 *
 * Хранилище читается при первой отрисовке в браузере, а показывается список
 * после чтения корзины (`ready`): на сервере хранилища нет, и до этого
 * разметка совпадает с серверной — пустой.
 */
export function MyOrders({ lang }: { lang: Locale }) {
  const t = CONTENT[lang]
  const a = t.account
  const { ready } = useStore()
  const [orders] = useState<SavedOrder[]>(() => (typeof window === 'undefined' ? [] : browserOrders()))

  if (!ready) return null

  if (!orders.length) {
    return (
      <div>
        <p className="t-lead">{a.empty}</p>
        <Link href={`/${lang}/catalog`} className="btn btn-wide mt-8">
          {t.cart.toShop}
        </Link>
      </div>
    )
  }

  return (
    <ul className="flex flex-col">
      {orders.map((o) => {
        const href = `/${lang}/orders/${encodeURIComponent(o.number)}`
        const date = placedAt(o.at, lang)
        return (
          <li
            key={o.number}
            className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2 border-t border-[var(--color-rule)] py-6"
          >
            <div className="min-w-0">
              {/* Номер — латиницей и цифрами: в арабской витрине без изоляции
                  его дефисы переставились бы справа налево. */}
              <Link href={href} className="lnk t-h3">
                <bdi>{o.number}</bdi>
              </Link>
              {date ? <p className="t-label t-muted pt-1">{a.placed.replace('{date}', date)}</p> : null}
            </div>
            <Link href={href} className="lnk tap t-label">
              {a.open}
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

/** Когда заказ впервые попал в этот браузер — по правилам языка витрины; не число — без даты. */
function placedAt(at: number, lang: Locale): string | null {
  if (typeof at !== 'number' || !Number.isFinite(at)) return null
  return new Intl.DateTimeFormat(INTL_LOCALE[lang], { dateStyle: 'long', timeStyle: 'short' }).format(at)
}
