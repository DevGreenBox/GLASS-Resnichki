'use client'

import { useState } from 'react'
import { CONTENT } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import { lastOrder } from '@/lib/orders-store'
import { returnLetter } from '@/lib/return-mail'
import { useStore } from '@/components/StoreProvider'

/**
 * «Написать о возврате» — письмо продавцу с готовой темой и заготовкой.
 *
 * Формы возврата на сайте нет: прежняя кнопка вела в форму кабинета, которая
 * после заполнения и фото отвечала «приём возвратов ещё не подключён» (аудит
 * E-04). Возврат принимает продавец — по почте из настроек админки.
 *
 * `mailto:` открывает почтовую программу, только если она есть: в Chrome без
 * настроенной почты нажатие не делает ничего, и покупательница оставалась ни с
 * чем (замечание тестировщика 15.11). Поэтому после нажатия под кнопкой
 * встаёт запасной путь: адрес и «Скопировать адрес», «Скопировать письмо» —
 * тему и заготовку вставляют в любую почту. Мессенджеры и телефон магазина —
 * ниже, в контактах (`SellerContacts`). Узнать, открылась ли почта, страница
 * не может, поэтому запасной путь показывается всем, кто нажал.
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
  const letter = returnLetter(r, email, number)
  /** Нажата ли кнопка: запасной путь — тем, кто пытался написать. */
  const [asked, setAsked] = useState(false)
  const [copied, setCopied] = useState<'address' | 'letter' | 'failed' | null>(null)

  // Буфер обмена есть только в защищённом контексте (https, localhost) и не
  // во всех браузерах: нет его или отказ — просим скопировать вручную, адрес
  // на экране выделяется целиком одним нажатием (`select-all`).
  const copy = async (what: 'address' | 'letter', text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(what)
    } catch {
      setCopied('failed')
    }
  }

  return (
    <>
      <a href={letter.href} className="btn btn-wide" onClick={() => setAsked(true)}>
        {r.write}
      </a>
      {asked ? (
        <div className="mt-6 max-w-xl" role="status">
          <p className="t-label">{r.noMail}</p>
          <p className="t-nav mt-3">
            <bdi dir="ltr" className="normal-case select-all">
              {email}
            </bdi>
          </p>
          <div className="mt-2 flex flex-wrap gap-x-6">
            <button type="button" className="lnk tap t-label" onClick={() => copy('address', email)}>
              {copied === 'address' ? r.copied : r.copyAddress}
            </button>
            <button type="button" className="lnk tap t-label" onClick={() => copy('letter', letter.text)}>
              {copied === 'letter' ? r.copied : r.copyLetter}
            </button>
          </div>
          {copied === 'failed' ? (
            <p className="t-label mt-2" style={{ color: 'var(--color-sale)' }}>
              {r.copyFailed}
            </p>
          ) : null}
        </div>
      ) : null}
    </>
  )
}
