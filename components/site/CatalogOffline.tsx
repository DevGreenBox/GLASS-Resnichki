import Link from 'next/link'
import { CONTENT } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import { ReloadButton } from '@/components/site/ReloadButton'

/**
 * Каталог не прочитан.
 *
 * Отличается от «ничего не нашлось» принципиально: там пусто потому, что
 * фильтры сузили выдачу, а здесь — потому что админка не ответила. Пустая
 * сетка молча говорила бы покупателю, что товар кончился, а это неправда.
 *
 * Та же геометрия, что у пустого состояния сетки: подложка и живой список
 * не должны расходиться по высоте.
 *
 * Без 'use client': блок нужен и серверной подложке каталога, и клиентской
 * сетке, а своего состояния у него нет.
 *
 * `card` — карточка товара, у которого не загрузилась только своя карточка, а
 * каталог работает (пачка 9а+++, М-1): «этот товар не загрузился», а не
 * «каталог недоступен». «Обновить страницу» есть всегда; `actions` — рядом «В
 * каталог» (отдельная страница, карточка товара), иначе — контакты.
 */
export function CatalogOffline({
  lang,
  card = false,
  actions = false,
  retryIn,
  renderedAt,
}: {
  lang: Locale
  card?: boolean
  actions?: boolean
  /** Через сколько секунд истекает срок кэша этой страницы — отсчёт на «Обновить» (`ReloadButton`). */
  retryIn?: number
  /** Когда отрисована эта копия страницы — отсчёт от неё (пачка 9а6). */
  renderedAt?: number
}) {
  const t = CONTENT[lang]
  return (
    <div className="border-t border-[var(--color-rule)] py-20 text-center">
      <p className="t-h3">{card ? t.catalog.cardOffline : t.catalog.offline}</p>
      <p className="t-label t-muted mx-auto mt-4 max-w-sm">{card ? t.catalog.cardOfflineHint : t.catalog.offlineHint}</p>
      {/* Подсказка зовёт обновить страницу и написать — оба действия здесь же:
          раньше в каталоге и на главной под ней не было ни кнопки, ни контактов,
          только подвал. На отдельной карточке вместо контактов — путь в каталог. */}
      <div className="mt-8 flex flex-wrap justify-center gap-4">
        <ReloadButton label={t.cart.refresh} waitLabel={t.cart.refreshIn} retryIn={retryIn} renderedAt={renderedAt} />
        {actions ? (
          <Link href={`/${lang}/catalog`} className="btn btn-wide">
            {t.cart.toShop}
          </Link>
        ) : (
          <Link href={`/${lang}/info/contacts`} className="btn btn-ghost btn-wide">
            {t.footer.contacts}
          </Link>
        )}
      </div>
    </div>
  )
}
