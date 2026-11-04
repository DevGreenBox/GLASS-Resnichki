'use client'

import Link from 'next/link'
import { Fragment, useState } from 'react'
import { CONTENT } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import { recentOrders, type SavedOrder } from '@/lib/orders-store'

/**
 * Свежие заказы этого браузера (за сутки, сначала последний) — для пустой
 * корзины и оформления.
 *
 * Хранилище читается один раз, при первой отрисовке в браузере. На сервере
 * его нет, и там список пуст, но разойтись разметке не с чем: корзина и
 * оформление до чтения своей корзины (`ready`) рисуют пустую заглушку, а блок
 * — только после, уже в браузере.
 */
export function useRecentOrders(): SavedOrder[] {
  const [orders] = useState(() => (typeof window === 'undefined' ? [] : recentOrders()))
  return orders
}

/**
 * «Ваш заказ GLS-… оформлен» + «Перейти к заказу» (аудит B-07).
 *
 * «Назад» со страницы банка перезагружает оформление (страницы витрины идут
 * с `no-store`, и Chrome не кладёт их в bfcache), а корзина к этому времени
 * уже пуста — заказ создан. Раньше покупатель видел «Корзина пуста» и не
 * видел пути к своему неоплаченному заказу. Теперь — ссылка на страницу
 * заказа: там «Оплатить», статус и опрос банка.
 *
 * Ключа в ссылке нет: страница заказа берёт его из того же хранилища, а в
 * адресе он осел бы в истории и журналах. Заказов несколько — последний
 * главный, остальные (до двух) строкой ниже.
 */
export function RecentOrders({ lang, orders }: { lang: Locale; orders: SavedOrder[] }) {
  const r = CONTENT[lang].checkout.recent
  if (!orders.length) return null
  const [last, ...more] = orders
  const href = (number: string) => `/${lang}/orders/${encodeURIComponent(number)}`
  // Номер — латиницей и цифрами: на арабской витрине без изоляции его дефисы
  // переставились бы справа налево.
  const [before, after = ''] = r.title.split('{number}')

  return (
    <div className="mt-8 max-w-xl border-t border-[var(--color-rule)] pt-6">
      <p className="t-lead">
        {before}
        <bdi>{last.number}</bdi>
        {after}
      </p>
      <p className="t-label t-muted mt-3">{r.note}</p>
      <Link href={href(last.number)} className="btn btn-wide mt-6">
        {r.open}
      </Link>
      {more.length ? (
        <p className="t-label t-muted mt-6">
          {r.more}{' '}
          {more.map((o, i) => (
            <Fragment key={o.number}>
              {i ? ', ' : null}
              <Link href={href(o.number)} className="lnk tap">
                <bdi>{o.number}</bdi>
              </Link>
            </Fragment>
          ))}
        </p>
      ) : null}
    </div>
  )
}
