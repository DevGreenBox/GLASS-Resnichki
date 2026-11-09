'use client'

import { CONTENT } from '@/lib/content'
import { INTL_LOCALE, formatAmount, type Locale } from '@/lib/i18n'
import {
  formatRate,
  optionBelowMin,
  optionCharge,
  paymentLineKind,
  rateDay,
  type ForeignTotals,
  type OrderPayment,
  type PayOption,
  type Rate,
} from '@/lib/pay-options'
import { Choice } from '@/components/site/Choice'

/**
 * «Как будете платить» — карта российского банка, СБП, Visa или Mastercard
 * иностранного банка (решение владельца 09.11.2026): в оформлении заказа и у кнопки
 * «Оплатить» на странице заказа.
 *
 * Название — по тому, чем платят, а не по сервису. Вариант виден всегда; заказ ниже
 * минимума — недоступен, с причиной, суммой и что делать (`payOptions.below`).
 * Под названием — сумма, которую спишет банк, в валюте варианта и подпись
 * курса: «24,97 $ — по курсу ЦБ на 06.11: 1 $ = 92,1234 ₽» (договор — сумма
 * видна ДО перехода к оплате). Суммы ещё нет (расчёт идёт) — только курс.
 *
 * Порядок — порядок админки, как у способов оплаты.
 */
export function PayOptionChoice({
  lang,
  name,
  options,
  value,
  onChange,
  rubTotal,
  foreign,
  className,
  disabled = false,
}: {
  lang: Locale
  name: string
  options: readonly PayOption[]
  value: string
  onChange: (id: string) => void
  /** Сумма заказа в рублях — из свежего расчёта или заказа; неизвестна — `null`. */
  rubTotal: number | null
  /** Суммы в валюте из расчёта (`totals.foreign`); нет — пересчёт по курсу варианта. */
  foreign?: ForeignTotals
  className?: string
  /** Выбор уже ушёл на сервер — менять его поздно. */
  disabled?: boolean
}) {
  return (
    <div className={`flex flex-col gap-px${className ? ` ${className}` : ''}`}>
      {options.map((o) => {
        const charge = rubTotal === null ? null : optionCharge(o, rubTotal, foreign)
        const sum = charge ? formatAmount(charge.amount, charge.currency, lang) : null
        const rate = charge?.rate ?? o.rate
        const caption = o.currency !== 'RUB' && rate ? rateCaption(lang, o.currency, rate) : null
        const t = CONTENT[lang].checkout.payOptions
        const below = charge !== null && optionBelowMin(o, charge.amount)
        const min = o.minAmount === undefined ? '' : formatAmount(o.minAmount, o.currency, lang)
        return (
          <Choice
            key={o.id}
            name={name}
            checked={value === o.id}
            onChange={() => onChange(o.id)}
            title={optionTitle(lang, o)}
            hint={
              <>
                {sum || caption ? (
                  <span className="block">
                    {sum ? <bdi>{sum}</bdi> : null}
                    {sum && caption ? ' — ' : null}
                    {caption}
                  </span>
                ) : null}
                {below ? (
                  <span className="block pt-1">
                    {t.below.replace('{min}', min).replace('{sum}', sum ?? '')}
                  </span>
                ) : null}
                {o.currency !== 'RUB' ? (
                  <span className="block pt-1">
                    {t.foreignNote}
                    {min && !below ? ` ${t.minNote.replace('{min}', min)}` : ''}
                  </span>
                ) : null}
                {o.id === 'sbp_rub' && o.provider === 'tbank' ? <span className="block pt-1">{t.sbpForm}</span> : null}
              </>
            }
            disabled={disabled || below}
          />
        )
      })}
      {options.find((o) => o.id === value)?.test ? (
        <p className="t-label mt-3 max-w-xl" role="status">
          {CONTENT[lang].checkout.payOptions.testNote}
        </p>
      ) : null}
    </div>
  )
}

/** Название варианта; валюта без слов — «Visa или Mastercard иностранного банка — USD». */
export function optionTitle(lang: Locale, option: Pick<PayOption, 'id' | 'currency'>): string {
  const o = CONTENT[lang].checkout.payOptions
  if (option.id === 'sbp_rub') return o.sbp
  if (option.currency === 'RUB') return o.card
  return option.currency === 'USD' || option.currency === 'EUR'
    ? o[option.currency]
    : o.other.replace('{cur}', option.currency)
}

/**
 * «по курсу ЦБ на 06.11: 1 $ = 92,1234 ₽» или «по курсу магазина: …». Дата
 * по-русски — ДД.ММ, как в договоре; в английской и арабской витрине — месяц
 * словом: «06.11» там читается и как 11 июня.
 */
export function rateCaption(lang: Locale, currency: string, rate: Rate): string {
  const t = CONTENT[lang].checkout.rate
  const unit = new Intl.NumberFormat(INTL_LOCALE[lang], {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(1)
  const rub = formatRate(rate.value, INTL_LOCALE[lang])
  return (rate.source === 'manual' ? t.manual : t.cbr)
    .replace('{date}', rateDate(lang, rate.date))
    .replace('{unit}', unit)
    .replace('{rate}', rub)
}

function rateDate(lang: Locale, date: string): string {
  if (lang === 'ru') return rateDay(date)
  const at = new Date(`${date}T00:00:00Z`)
  return Number.isNaN(at.getTime())
    ? date
    : new Intl.DateTimeFormat(INTL_LOCALE[lang], { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(at)
}

/**
 * Оплата заказа в валюте — строкой под суммой заказа (пачка 11): «Оплачено:
 * 25,37 $ (2 300 ₽ по курсу ЦБ на 06.11: 1 $ = 92,1234 ₽)» или «К оплате: …»,
 * пока ждём банк. Отказ банка — строки нет (`paymentLineKind`). Курса в заказе
 * нет — только рубли в скобках.
 */
export function paymentLine(
  lang: Locale,
  payment: OrderPayment,
  order: { grandTotal: number; currency: string; paymentStatus: string },
  /** Заказ открыт (не закрыт и не на проверке): только тогда «К оплате». */
  open = true,
): string | null {
  const kind = paymentLineKind(order.paymentStatus, open)
  if (!kind) return null
  const s = CONTENT[lang].checkout.status
  const rub = formatAmount(order.grandTotal, order.currency, lang)
  const rubText = payment.rate ? `${rub} ${rateCaption(lang, payment.currency, payment.rate)}` : rub
  return (kind === 'paid' ? s.paidIn : s.dueIn)
    .replace('{sum}', formatAmount(payment.amount, payment.currency, lang))
    .replace('{rub}', rubText)
}
