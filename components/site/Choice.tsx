'use client'

import { useId } from 'react'

/**
 * Строка выбора: способ доставки, пункт выдачи, способ оплаты. Как в корзине.
 *
 * Жила внутри оформления заказа; вынесена, когда выбор способа оплаты
 * понадобился и у кнопки «Оплатить» на странице заказа — две разные рамки для
 * одного и того же жеста читались бы как два разных магазина.
 *
 * Радиокнопка настоящая, а не нарисованная: строки с одним `name` — одна
 * группа, и браузер сам водит по ней стрелками, а Tab попадает в отмеченную.
 *
 * `note` — короткая справка справа (часы пункта выдачи), `hint` — строка под
 * названием (что откроется при оплате). Подсказка подключена описанием, а не
 * именем: экранный диктор называет пункт коротко — «Картой или по СБП,
 * переключатель», — а пояснение читает следом, отдельно от имени.
 *
 * `disabled` — пока выбранное уже ушло на сервер (заказ отправляется): строка
 * не должна обещать, что выбор ещё можно поменять.
 */
export function Choice({
  name,
  id,
  checked,
  onChange,
  title,
  note,
  hint,
  disabled = false,
}: {
  name: string
  id?: string
  checked: boolean
  onChange: () => void
  title: string
  note?: string
  hint?: string
  disabled?: boolean
}) {
  const uid = useId()
  const titleId = `${uid}-title`
  const hintId = `${uid}-hint`

  return (
    <label
      className={`flex items-start justify-between gap-4 border px-3 py-3 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
      style={{ borderColor: checked ? 'var(--color-ink)' : 'var(--color-rule)' }}
    >
      <span className="flex items-start gap-3">
        <input
          type="radio"
          id={id}
          name={name}
          checked={checked}
          onChange={onChange}
          disabled={disabled}
          aria-labelledby={hint ? titleId : undefined}
          aria-describedby={hint ? hintId : undefined}
          className="mt-1 accent-[var(--color-ink)]"
        />
        <span>
          <span id={titleId} className="t-nav block">
            {title}
          </span>
          {hint ? (
            <span id={hintId} className="t-label t-muted block pt-1">
              {hint}
            </span>
          ) : null}
        </span>
      </span>
      {note ? <span className="t-label t-muted shrink-0">{note}</span> : null}
    </label>
  )
}
