'use client'

import Link from 'next/link'
import { useState } from 'react'
import { CONTENT, type ShopContacts } from '@/lib/content'
import { SHOP_CURRENCY, formatAmount, formatLength, type Locale } from '@/lib/i18n'
import { variantLabel, type Product, type Variant } from '@/lib/catalog'
import { priceNote } from '@/lib/checkout-delivery'
import { useStore } from '@/components/StoreProvider'
import { SellerContacts } from '@/components/site/SellerContacts'

/**
 * Блок покупки: цена, выбор варианта, кнопка.
 *
 * Клиентский, потому что цена пересчитывается в валюту покупателя, а корзина
 * живёт в localStorage. Цена не в рублях — справочная, со знаком «≈», и под
 * ней сказано, по чьему курсу и сколько это в рублях (аудит E-18, Н-3). «Оплата
 * в рублях» — только там, где заказ оформляется на сайте; в страну через
 * менеджера оплату и валюту согласует он, и это сказано сразу (`priceNote`).
 *
 * «Нет в наличии» — не тупик (пачка 10г, Т6): под кнопкой — «напишите
 * менеджеру, подскажет, когда появится, или подберёт замену» и контакты
 * магазина (телефон, почта, WhatsApp, Instagram) с темой «Нет в наличии:
 * товар, вариант». Остаток мог держать неоплаченный заказ (резерв снимается
 * при отмене), а товар — вернуться. В липкой полосе телефона вместо
 * погашенной кнопки — «Написать менеджеру», к этим контактам.
 */
export function ProductBuy({
  product,
  lang,
  contacts = { phone: null, email: null },
}: {
  product: Product
  lang: Locale
  /** Как связаться с магазином — для «Нет в наличии». */
  contacts?: ShopContacts
}) {
  const t = CONTENT[lang]
  const { add, price, cart, currency, country, rates } = useStore()
  const note = priceNote(country, currency, rates)

  // Стартуем с первого доступного варианта: предвыбранный «нет в наличии»
  // выглядит как поломка. Если нет ни одного — остаёмся на первом.
  const first = product.variants.findIndex((v) => v.inStock)
  const [sel, setSel] = useState(first === -1 ? 0 : first)

  const variant = product.variants[sel]
  /* «В корзине» — не память кнопки, а состояние корзины: после перезагрузки
     страницы кнопка обязана показывать то же самое, что показывает счётчик в
     шапке. Строка ищется по паре товар-артикул: другая длина той же линейки —
     другая строка, и статус у неё свой. */
  const inCart = cart.some((l) => l.id === product.id && l.variant === variant.sku)
  const discount = product.oldPrice
    ? Math.round((1 - product.price / product.oldPrice) * 100)
    : (product.discount ?? null)

  const pick = (i: number) => setSel(i)
  // Подпись варианта без неуказанного в админке: «MIX 8–14 MM», а не «… · —».
  const label = (v: Variant) => variantLabel(formatLength(v.length, lang), v.curl)

  /* Одна и та же кнопка стоит в панели и в липкой полосе.
     Добавленный товар превращает её в ссылку на корзину: надпись «в корзине»
     сообщает состояние, и нажатие на неё должно вести туда, о чём она
     сообщает. Раньше повторное нажатие молча добавляло вторую штуку —
     количество меняют в самой корзине, а не вслепую отсюда. */
  const cta = (className: string, sticky = false) =>
    sticky && !variant.inStock && !inCart ? (
      <a href="#ask-manager" className={`btn ${className}`}>
        {t.product.ask}
      </a>
    ) : inCart ? (
      <Link href={`/${lang}/cart`} className={`btn ${className}`}>
        {t.product.added}
      </Link>
    ) : (
      <button
        type="button"
        className={`btn ${className}`}
        disabled={!variant.inStock}
        onClick={() => add(product.id, variant.sku)}
      >
        {variant.inStock ? t.product.add : t.product.unavailable}
      </button>
    )

  return (
    <div>
      {/* Цены нет (в админке 0) — нет и строки цены: товар не продаётся. */}
      {product.price > 0 ? (
        <p className="flex flex-wrap items-baseline gap-3">
          <span className="t-price">{price(product.price)}</span>
          {/* Старая цена показывается только когда она есть. Плашка со скидкой
              живёт отдельно: процент подтверждён витриной, а прайс — нет. */}
          {product.oldPrice ? (
            <span className="t-label t-muted line-through">{price(product.oldPrice)}</span>
          ) : null}
          {discount ? <span className="badge badge-sale">−{discount}%</span> : null}
        </p>
      ) : null}
      {note.rub && note.rate && product.price > 0 ? (
        <p className="t-label t-muted mt-2">
          {t.product.rateNote[note.rate]}
          {' · '}
          {t.product[note.rub === 'charge' ? 'rubPrice' : 'rubList'].replace(
            '{sum}',
            formatAmount(product.price, SHOP_CURRENCY, lang),
          )}
        </p>
      ) : null}
      {note.manager && product.price > 0 ? <p className="t-label t-muted mt-2">{t.region.manager}</p> : null}

      {/* Варианты — настоящая радиогруппа: стрелки, disabled и объявление
          группы достаются от браузера. Недоступные видны, но не выбираются.

          Группа не показывается, если выбирать нечего: у части позиций вариант
          один и ни длины, ни изгиба у него нет — пустой чип читался бы как
          сбой данных, а не как «характеристик пока нет». */}
      {product.variants.length > 1 || label(variant) ? (
      <fieldset className="mt-8 border-0 p-0">
        <legend className="t-label t-muted">{t.product.variant}</legend>
        <div className="mt-3 flex flex-wrap gap-2">
          {product.variants.map((v, i) => (
            <label
              key={v.sku}
              className="t-label inline-flex cursor-pointer items-center border border-[var(--color-rule)] px-4 py-3 has-[:checked]:border-[var(--color-ink)] has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-35 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-[3px] has-[:focus-visible]:outline-[var(--color-ink)]"
            >
              <input
                type="radio"
                name="variant"
                className="sr-only"
                value={v.sku}
                checked={i === sel}
                disabled={!v.inStock}
                onChange={() => pick(i)}
              />
              <span>{label(v) || v.sku}</span>
              {!v.inStock ? <span className="ms-2 t-muted">({t.catalog.outOfStock})</span> : null}
            </label>
          ))}
        </div>
      </fieldset>
      ) : null}

      <p className="t-label t-muted mt-4">
        {t.product.sku}: {variant.sku}
      </p>

      {cta('mt-6 hidden w-full lg:inline-flex')}

      {/* Нет в наличии — путь к живому человеку, а не погашенная кнопка. */}
      {!variant.inStock && !inCart ? (
        <div id="ask-manager" className="mt-6 scroll-mt-[calc(var(--header-h)+1.5rem)] border-t border-[var(--color-rule)] pt-6">
          <h2 className="t-label">{t.product.ask}</h2>
          <p className="t-label t-muted mt-2 normal-case tracking-normal">{t.product.askNote}</p>
          <SellerContacts
            lang={lang}
            contacts={contacts}
            className="mt-4"
            subject={t.product.askSubject.replace(
              '{item}',
              [product.name[lang], label(variant) || variant.sku].filter(Boolean).join(' · '),
            )}
          />
        </div>
      ) : null}

      {/*
        Мобильное решение: панель покупки уезжает вверх, как только читаешь
        описание, а телефон — основная сцена. Поэтому действие дублируется
        липкой полосой у нижнего края, в зоне большого пальца. На десктопе
        полосы нет: там вся колонка покупки и так липкая, дубль был бы шумом.
      */}
      <div className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-[var(--color-rule)] bg-[var(--color-paper)] lg:hidden">
        <div className="wrap flex items-center gap-4 py-3">
          <div className="min-w-0">
            <p className="t-price">{price(product.price)}</p>
            {label(variant) ? <p className="t-label t-muted truncate">{label(variant)}</p> : null}
          </div>
          {cta('flex-1', true)}
        </div>
      </div>
    </div>
  )
}
