'use client'

import { providerText } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import { Choice } from '@/components/site/Choice'

/**
 * Выбор способа онлайн-оплаты — в оформлении заказа и у кнопки «Оплатить».
 *
 * Порядок строк — порядок админки: какой способ ставить первым, решает
 * магазин, а не витрина. Подпись группы — забота того, кто её вставляет:
 * в оформлении это заголовок блока «Оплата», у кнопки — своя строка.
 */
export function PaymentChoice({
  lang,
  name,
  providers,
  value,
  onChange,
  className,
  disabled = false,
}: {
  lang: Locale
  name: string
  providers: string[]
  value: string
  onChange: (code: string) => void
  className?: string
  /** Выбор уже ушёл на сервер — менять его поздно. */
  disabled?: boolean
}) {
  return (
    <div className={`flex flex-col gap-px${className ? ` ${className}` : ''}`}>
      {providers.map((code) => {
        const text = providerText(lang, code)
        return (
          <Choice
            key={code}
            name={name}
            checked={value === code}
            onChange={() => onChange(code)}
            title={text.title}
            hint={text.note}
            disabled={disabled}
          />
        )
      })}
    </div>
  )
}
