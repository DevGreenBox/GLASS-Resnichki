'use client'

import Link from 'next/link'
import Image from 'next/image'
import { useEffect, useState } from 'react'
import { CONTENT, PRICE_BLANK } from '@/lib/content'
import { COUNTRIES, countryLabel, type Locale, formatLength } from '@/lib/i18n'
import { useCatalog } from '@/components/CatalogProvider'
import { promoDiscount, useStore } from '@/components/StoreProvider'
import { PhotoBlank } from '@/components/site/PhotoBlank'
import { RecentOrders, useRecentOrders } from '@/components/site/RecentOrders'
import { Select } from '@/components/site/Select'
import { servedOnline } from '@/lib/checkout-delivery'

/**
 * Корзина.
 *
 * Считает на клиенте и мгновенно: количество и промокод меняют сумму без
 * перезагрузки — это требование брифа.
 *
 * Доставку корзина не считает и не обещает. Её цену, бесплатный порог и способ
 * знает только админка, и считает она по городу из подсказки СДЭК, а город
 * спрашивают на оформлении. Своя цифра здесь была бы выдумкой: раньше корзина
 * брала 450 ₽ «курьером» и вписывала их в «Итого», хотя города никто не
 * называл. Поэтому в строке доставки — «рассчитаем при оформлении», а итог
 * подписан как итог без доставки. В страну, куда заказ пока принимает
 * менеджер (`servedOnline`), так и написано — «через менеджера».
 */

export function CartView({ lang }: { lang: Locale }) {
  const t = CONTENT[lang]
  const { products, ok } = useCatalog()
  const { cart, setQty, remove, add, promo, applyPromo, clearPromo, price, country, setCountry, ready } =
    useStore()
  // Удаление обратимо: диалог подтверждения на каждый товар раздражает,
  // а необратимое удаление в один клик — потерянный заказ.
  const [undo, setUndo] = useState<{ id: string; variant: string; qty: number } | null>(null)
  const [code, setCode] = useState('')
  const blank = PRICE_BLANK[lang]
  const [promoError, setPromoError] = useState(false)
  // Свежие заказы этого браузера — для пустой корзины: «Назад» из банка
  // приводит сюда уже без корзины, и путь к заказу должен быть на виду.
  const recent = useRecentOrders()

  useEffect(() => {
    if (!undo) return
    const id = setTimeout(() => setUndo(null), 7000)
    return () => clearTimeout(id)
  }, [undo])

  const lines = cart
    .map((l) => {
      const product = products.find((p) => p.id === l.id)
      if (!product) return null
      // Имя `variant` в строке корзины — это артикул; разворачиваем его в объект
      // под другим именем, иначе строковый ключ потерялся бы.
      const info = product.variants.find((v) => v.sku === l.variant)
      return { ...l, product, info }
    })
    .filter((l): l is NonNullable<typeof l> => l !== null)

  const subtotal = lines.reduce((s, l) => s + l.product.price * l.qty, 0)
  const discount = Math.round(subtotal * promoDiscount(promo))
  const total = subtotal - discount

  /**
   * Прайса от клиента нет: у всех позиций цена 0. Раньше корзина всё равно
   * показывала итог — в него попадала одна доставка, и покупатель видел
   * «ИТОГО 9,78 $» за три палетки. Это враньё, а не заглушка.
   *
   * Пока хотя бы у одной строки нет цены, суммы не считаются вовсе и
   * оформление недоступно. Проставят прайс в lib/catalog.ts — блок оживёт сам.
   */
  const priceless = lines.some((l) => l.product.price <= 0)

  // До чтения localStorage не показываем ни пустую корзину, ни товары —
  // иначе на долю секунды мигнёт «корзина пуста» у того, у кого она полная.
  if (!ready) return <div className="wrap sec" style={{ minHeight: '50vh' }} />

  const undoStrip = undo ? (
    <p
      className="t-label mt-6 flex flex-wrap items-center gap-4 border-y border-[var(--color-rule)] py-4"
      role="status"
    >
      <span>{t.actions.removed}</span>
      <button
        type="button"
        className="lnk tap"
        onClick={() => {
          add(undo.id, undo.variant, undo.qty)
          setUndo(null)
        }}
      >
        {t.actions.undo}
      </button>
    </p>
  ) : null

  if (!lines.length) {
    /* Строки в корзине есть, а каталога нет (админка не ответила): развернуть
       артикул в товар нечем. Сказать «корзина пуста» значило бы соврать — и
       хуже того, человек решил бы, что заказ потерялся. Сами строки при этом
       целы и покажутся, как только каталог прочитается. */
    const lost = !ok && cart.length > 0
    // Свежий заказ есть — главная кнопка у него, а каталог — второй.
    const hasOrder = !lost && recent.length > 0
    return (
      <section className="wrap sec-tall">
        <h1 className="t-h2">{t.cart.title}</h1>
        {undoStrip}
        {hasOrder ? <RecentOrders lang={lang} orders={recent} /> : null}
        <p className={`t-lead t-muted ${hasOrder ? 'mt-10' : 'mt-6'}`}>{lost ? t.catalog.offline : t.cart.empty}</p>
        {lost ? <p className="t-label t-muted mt-3 max-w-sm">{t.catalog.offlineHint}</p> : null}
        <Link href={`/${lang}/catalog`} className={`btn btn-wide mt-8${hasOrder ? ' btn-ghost' : ''}`}>
          {t.cart.toShop}
        </Link>
      </section>
    )
  }

  return (
    <section className="wrap sec">
      <h1 className="t-h2">{t.cart.title}</h1>

      {undoStrip}

      {/* До lg — одна колонка `grid-cols-1`, то есть minmax(0, 1fr): иначе
          колонка росла по самому широкому содержимому, и поле промокода в
          арабском шрифте раздвигало страницу на 390 до 522 px. */}
      <div className="mt-10 grid grid-cols-1 gap-12 lg:grid-cols-12 lg:gap-[var(--col-gap)]">
        {/* Список товаров */}
        <ul className="lg:col-span-7">
          {lines.map((l) => (
            <li
              key={`${l.id}-${l.variant}`}
              className="grid grid-cols-[88px_1fr] gap-4 border-t border-[var(--color-rule)] py-6 sm:grid-cols-[112px_1fr] sm:gap-6"
            >
              <Link
                href={`/${lang}/product/${l.product.slug}`}
                className="tile aspect-square"
                // У заглушки подпись «— ФОТО —», и ссылка звучала бы ею, а не товаром.
                aria-label={l.product.images[0] ? undefined : l.product.name[lang]}
              >
                {/* Товар без фото — заглушка, как на оформлении: `<img>` без
                    адреса браузер рисует значком битой картинки. */}
                {l.product.images[0] ? (
                  <Image
                    src={l.product.images[0]}
                    alt={l.product.name[lang]}
                    width={300}
                    height={300}
                    sizes="112px"
                  />
                ) : (
                  <PhotoBlank note={t.product.photoBlank} compact />
                )}
              </Link>

              <div className="flex flex-col gap-3">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="t-label">
                      <Link href={`/${lang}/product/${l.product.slug}`} className="lnk">
                        {l.product.name[lang]}
                      </Link>
                    </h2>
                    <p className="t-label t-muted pt-1">
                      {l.info ? `${formatLength(l.info.length, lang)} · ${l.info.curl}` : l.variant}
                    </p>
                  </div>
                  <p className="t-price whitespace-nowrap">{price(l.product.price * l.qty)}</p>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center border border-[var(--color-rule)]">
                    <button
                      type="button"
                      className="t-nav h-10 w-10"
                      onClick={() => setQty(l.id, l.variant, l.qty - 1)}
                      aria-label={`${t.cart.qty} −`}
                    >
                      −
                    </button>
                    <span className="t-price w-8 text-center" aria-live="polite">
                      {l.qty}
                    </span>
                    <button
                      type="button"
                      className="t-nav h-10 w-10"
                      onClick={() => setQty(l.id, l.variant, l.qty + 1)}
                      aria-label={`${t.cart.qty} +`}
                    >
                      +
                    </button>
                  </div>
                  <button
                    type="button"
                    className="lnk tap t-label t-muted"
                    onClick={() => {
                      setUndo({ id: l.id, variant: l.variant, qty: l.qty })
                      remove(l.id, l.variant)
                    }}
                  >
                    {t.cart.remove}
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>

        {/* Итоги. Липнут на десктопе: длинный список не должен уводить сумму
            за пределы экрана. На мобиле — обычным потоком внизу. */}
        <aside className="lg:col-span-5 lg:sticky lg:top-28 lg:self-start">
          <div className="border-t border-[var(--color-ink)] pt-6">
            {/* Страна: от неё валюта и зона доставки. Способ доставки
                выбирают на оформлении — там же, где город. */}
            <Select
              label={t.cart.country}
              block
              boxed
              value={country}
              onChange={setCountry}
              options={COUNTRIES.map((c) => ({ value: c.code, label: countryLabel(c, lang) }))}
            />

            {/* Промокод */}
            <form
              className="mt-6"
              onSubmit={(e) => {
                e.preventDefault()
                const ok = applyPromo(code)
                setPromoError(!ok)
                if (ok) setCode('')
              }}
            >
              <label className="t-label t-muted" htmlFor="promo">
                {t.cart.promo}
              </label>
              <div className="mt-2 flex gap-px">
                <input
                  id="promo"
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value)
                    setPromoError(false)
                  }}
                  className="t-nav min-w-0 flex-1 border border-[var(--color-rule)] bg-transparent px-3 py-3 uppercase"
                  aria-invalid={promoError}
                  aria-describedby={promoError ? 'promo-error' : undefined}
                />
                {/* Кнопка не гаснет на пустом поле — как и у подписки:
                    погашенная кнопка встречает человека серым прямоугольником
                    и читается сломанной, а пустой промокод и так не подойдёт и
                    скажет об этом словами. */}
                <button type="submit" className="btn px-5">
                  {t.cart.promoApply}
                </button>
              </div>
              {promoError ? (
                <p id="promo-error" className="t-label pt-2" style={{ color: 'var(--color-sale)' }}>
                  {t.cart.promoBad}
                </p>
              ) : null}
              {promo ? (
                <p className="t-label pt-2 flex items-center gap-2">
                  <span className="badge badge-sale">{promo}</span>
                  {t.cart.promoOk}
                  <button type="button" className="lnk t-muted" onClick={clearPromo}>
                    {t.cart.remove}
                  </button>
                </p>
              ) : null}
            </form>

            {/* Суммы */}
            <dl className="mt-8 flex flex-col gap-2">
              <Row label={t.cart.subtotal} value={priceless ? blank : price(subtotal)} />
              {discount && !priceless ? (
                <Row label={t.cart.promo} value={`− ${price(discount)}`} accent />
              ) : null}
              <Row
                label={t.cart.shipping}
                value={servedOnline(country) ? t.cart.shippingLater : t.cart.shippingManual}
              />
            </dl>

            <hr className="hr my-5" />
            <div className="flex items-baseline justify-between">
              <span className="t-h3">{t.cart.totalNoShipping}</span>
              <span className="t-h3" aria-live="polite">
                {priceless ? blank : price(total)}
              </span>
            </div>

            {/* Оформление — ссылка, а не кнопка: это переход на страницу, и
                он обязан работать по Ctrl+клику и в новой вкладке.

                Пустая цена в каталоге больше не закрывает оформление. Цены,
                скидку и доставку считает админка (`/cart/quote`), и её расчёт
                не зависит от того, проставлен ли тестовый прайс витрины;
                не считается только итог в этой колонке — о чём и сказано
                строкой ниже. */}
            <Link href={`/${lang}/checkout`} className="btn mt-6 block w-full text-center">
              {t.cart.checkout}
            </Link>
            {priceless ? (
              <p className="t-label t-muted pt-3">{t.cart.pricePending}</p>
            ) : null}
          </div>
        </aside>
      </div>
    </section>
  )
}

function Row({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="t-label t-muted">{label}</dt>
      <dd className="t-price" style={accent ? { color: 'var(--color-sale)' } : undefined}>
        {value}
      </dd>
    </div>
  )
}
