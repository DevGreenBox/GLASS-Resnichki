import { CONTENT } from '@/lib/content'
import type { Locale } from '@/lib/i18n'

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
 */
export function CatalogOffline({ lang }: { lang: Locale }) {
  const t = CONTENT[lang]
  return (
    <div className="border-t border-[var(--color-rule)] py-20 text-center">
      <p className="t-h3">{t.catalog.offline}</p>
      <p className="t-label t-muted mx-auto mt-4 max-w-sm">{t.catalog.offlineHint}</p>
    </div>
  )
}
