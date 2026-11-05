'use client'

import Link from 'next/link'
import { CONTENT } from '@/lib/content'
import { plural, type Locale } from '@/lib/i18n'
import { useCatalog } from '@/components/CatalogProvider'
import { useStore } from '@/components/StoreProvider'
import { PhotoBlank } from '@/components/site/PhotoBlank'
import { ProductCard } from '@/components/site/ProductCard'
import { ReloadButton } from '@/components/site/ReloadButton'

/**
 * Избранное.
 *
 * Сердце на карточке работало с самого начала и складывало товар в
 * localStorage — но открыть отложенное было негде, и отметка вела в никуда.
 * Здесь она наконец во что-то ведёт.
 *
 * Регистрации не требует намеренно: список живёт на устройстве, как и
 * корзина. Это сказано первой строкой — иначе человек, отметивший товар с
 * телефона, будет искать его с ноутбука и не найдёт.
 *
 * Порядок — как в каталоге, а не по времени отметки: список отмеченного
 * читают как витрину, и знать, что отложено раньше, а что позже, незачем.
 *
 * До готовности хранилища не рисуем ничего: на сервере localStorage нет, и
 * пустое состояние, мелькнувшее на долю секунды перед списком, читается
 * ошибкой.
 *
 * Отметка, чья карточка не загрузилась (аудит E-05), видна строкой-заглушкой
 * с «Не загрузилось» и «Убрать» (пачка 9а+++, С-2): раньше счётчик в шапке
 * считал её, а на странице её не было — ни показать, ни убрать. Счёт под
 * заголовком — по видимому: товары и заглушки, столько же, сколько в шапке.
 */
export function FavoritesView({
  lang,
  retryIn,
  renderedAt,
}: {
  lang: Locale
  retryIn?: number
  renderedAt?: number
}) {
  const t = CONTENT[lang]
  const { products, ok } = useCatalog()
  const { favorites, ready, toggleFavorite } = useStore()
  const items = products.filter((p) => favorites.includes(p.id))
  const unread = favorites.filter((id) => !products.some((p) => p.id === id))
  const shown = items.length + unread.length
  // Заглушки — после товаров; одни заглушки — со словами, почему.
  const unreadList = unread.length ? (
    <div className="mt-10 max-w-2xl">
      {items.length ? null : <p className="t-h3">{ok ? t.cart.unreadOnly : t.catalog.offline}</p>}
      <ul className={items.length ? '' : 'mt-6'}>
        {unread.map((id) => (
          <li
            key={id}
            className="grid grid-cols-[56px_1fr] items-start gap-4 border-t border-[var(--color-rule)] py-4"
          >
            <span className="tile aspect-square">
              <PhotoBlank compact />
            </span>
            <span className="flex items-start justify-between gap-3">
              <span>
                <span className="t-label block">
                  <bdi>{id}</bdi>
                </span>
                <span className="t-label block pt-1" style={{ color: 'var(--color-sale)' }}>
                  {t.cart.unread}
                </span>
              </span>
              <button type="button" className="lnk tap t-label t-muted" onClick={() => toggleFavorite(id)}>
                {t.cart.remove}
              </button>
            </span>
          </li>
        ))}
      </ul>
      <ReloadButton
        label={t.cart.refresh}
        waitLabel={t.cart.refreshIn}
        retryIn={retryIn}
        renderedAt={renderedAt}
        className="lnk tap t-label mt-4 inline-block"
      />
    </div>
  ) : null

  return (
    <section className="sec">
      <div className="wrap">
        <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-3">
          <h1 className="t-h2">{t.favorites.title}</h1>
          {ready && shown ? (
            <p className="t-label t-muted tabular-nums">
              {plural(shown, lang, t.catalog.items)}
            </p>
          ) : null}
        </div>

        <p className="t-lead t-muted mt-4 max-w-xl">{t.favorites.lead}</p>

        {!ready ? null : shown ? (
          <>
            {items.length ? (
              <div className="mt-10 grid grid-cols-12 gap-x-[var(--col-gap)] gap-y-12">
                {items.map((p, i) => (
                  <div key={p.id} className="col-span-6 md:col-span-4 lg:col-span-3">
                    <ProductCard product={p} lang={lang} priority={i < 4} />
                  </div>
                ))}
              </div>
            ) : null}
            {unreadList}

            {/* Действие в конце списка: отложенное просматривают, чтобы решить,
                и решение чаще звучит как «посмотрю ещё», чем как «беру это». */}
            <Link href={`/${lang}/catalog`} className="btn btn-wide mt-12">
              {t.cart.toShop}
            </Link>
          </>
        ) : (
          <div className="mt-10 border-t border-[var(--color-rule)] py-20 text-center">
            {/* Отметок нет. Отметки без товара (каталог не прочитан или их
                карточки не загрузились) сюда не попадают: они видны выше
                заглушками с «Убрать». */}
            <p className="t-h3">{t.favorites.empty}</p>
            <p className="t-label t-muted mx-auto mt-4 max-w-xs">{t.favorites.emptyHint}</p>
            <Link href={`/${lang}/catalog`} className="btn btn-wide mt-8">
              {t.cart.toShop}
            </Link>
          </div>
        )}
      </div>
    </section>
  )
}
