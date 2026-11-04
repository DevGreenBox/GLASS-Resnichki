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
 * `hint` — строка под названием: что откроется при оплате, тип и часы пункта
 * выдачи. Подсказка подключена описанием, а не именем: экранный диктор
 * называет пункт коротко — «Картой или по СБП, переключатель», — а пояснение
 * читает следом, отдельно от имени.
 *
 * Справки сбоку от названия нет намеренно. Часы пункта выдачи стояли там
 * колонкой, которая не сжимается, и на 390 px зажимали адрес в 170 px, а сами
 * обрезались рамкой — в арабской витрине левой (живая проверка 04.11.2026).
 * Всё, что длиннее слова, идёт строкой под названием и переносится.
 *
 * `title` и `hint` — не только строки: адрес пункта на кириллице в арабской
 * витрине передаётся в `<bdi>`, иначе индекс уезжает в конец строки.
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
  hint,
  disabled = false,
}: {
  name: string
  id?: string
  checked: boolean
  onChange: () => void
  title: React.ReactNode
  hint?: React.ReactNode
  disabled?: boolean
}) {
  const uid = useId()
  const titleId = `${uid}-title`
  const hintId = `${uid}-hint`

  return (
    <label
      className={`flex items-start gap-3 border px-3 py-3 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
      style={{ borderColor: checked ? 'var(--color-ink)' : 'var(--color-rule)' }}
    >
      <input
        type="radio"
        id={id}
        name={name}
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        aria-labelledby={hint ? titleId : undefined}
        aria-describedby={hint ? hintId : undefined}
        className="mt-1 shrink-0 accent-[var(--color-ink)]"
      />
      <span className="min-w-0 wrap-break-word">
        <span id={titleId} className="t-nav block">
          {title}
        </span>
        {hint ? (
          <span id={hintId} className="t-label t-muted block pt-1">
            {hint}
          </span>
        ) : null}
      </span>
    </label>
  )
}
