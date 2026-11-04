'use client'

import { useState } from 'react'
import { CONTENT } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import { lastOrder } from '@/lib/orders-store'
import { useStore } from '@/components/StoreProvider'

/**
 * «Написать о возврате» — письмо продавцу с готовой темой и заготовкой.
 *
 * Формы возврата на сайте нет: прежняя кнопка вела в форму кабинета, которая
 * после заполнения и фото отвечала «приём возвратов ещё не подключён» (аудит
 * E-04). Возврат принимает продавец — по почте из настроек админки.
 *
 * В тему и заготовку встаёт номер последнего заказа этого браузера, если он
 * есть, — покупатель поправит его в письме, если возвращает другой. Номер
 * читается из хранилища и подставляется после чтения корзины (`ready`): на
 * сервере хранилища нет, и до этого ссылка совпадает с серверной — без номера.
 */
export function ReturnMail({ lang, email }: { lang: Locale; email: string }) {
  const r = CONTENT[lang].info.returns
  const { ready } = useStore()
  const [last] = useState(() => (typeof window === 'undefined' ? null : lastOrder()))
  const number = ready ? (last?.number ?? '') : ''
  const subject = r.subject.replace('{number}', number).trim()
  const body = r.mailBody.replace('{number}', number)
  const href = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`

  return (
    <a href={href} className="btn btn-wide">
      {r.write}
    </a>
  )
}
