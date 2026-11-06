import { Fragment } from 'react'
import type { Product } from '@/lib/catalog'
import type { Locale } from '@/lib/i18n'

/**
 * Шаблон с `{items}` → текст с названиями позиций: «Нет в наличии: …»,
 * «Сняты с продажи: …» — на оформлении и в корзине одинаково.
 *
 * Каждое название — в `<bdi>`: на арабской витрине оно бывает по-русски
 * (перевода в админке нет), и без изоляции соседние знаки строки
 * переставлялись бы. Позиции нет в каталоге браузера — её slug.
 *
 * `left` — сколько осталось (lib/checkout-items, `stockLeft`, пачка 10г, Н5):
 * у названной позиции после названия — `leftNote` с `{n}`, «(осталось 2 шт.)».
 * Раньше «уменьшите количество» писалось вслепую.
 */
export function ItemsText({
  template,
  slugs,
  products,
  lang,
  left,
  leftNote,
}: {
  template: string
  slugs: readonly string[]
  products: readonly Product[]
  lang: Locale
  left?: Readonly<Record<string, number>>
  leftNote?: string
}) {
  const [before, after = ''] = template.split('{items}')
  const sep = lang === 'ar' ? '، ' : ', '
  return (
    <>
      {before}
      {slugs.map((slug, i) => (
        <Fragment key={slug}>
          {i ? sep : ''}
          <bdi>{products.find((p) => p.slug === slug)?.name[lang] ?? slug}</bdi>
          {leftNote && left && Object.hasOwn(left, slug) ? ` ${leftNote.replace('{n}', String(left[slug]))}` : ''}
        </Fragment>
      ))}
      {after}
    </>
  )
}
