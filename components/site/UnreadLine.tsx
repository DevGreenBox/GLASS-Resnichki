import { PhotoBlank } from '@/components/site/PhotoBlank'
import type { CartLine } from '@/components/StoreProvider'

/**
 * Строка корзины, чью карточку админка сейчас не отдала (пачка 9а++, аудит
 * E-05): товар не снят, а не загрузился. Раньше такая строка не рисовалась
 * вовсе — ни показать, ни убрать, а оформление ждало, «пока загрузятся все»;
 * одна стабильно сломанная карточка запирала корзину навсегда. Теперь она
 * видна заглушкой — с тем, что о ней известно из самой строки: название (если
 * сохранилось при добавлении, иначе slug), артикул варианта, количество, —
 * пометкой `note` и «Убрать». Цены нет: её знает только карточка.
 *
 * `compact` — сводка оформления (кадр 56 px), иначе — список корзины.
 * Название и артикул — в `<bdi>`: на арабской витрине они бывают по-русски
 * или латиницей.
 */
export function UnreadLine({
  line,
  note,
  removeLabel,
  onRemove,
  compact = false,
}: {
  line: CartLine
  note: string
  removeLabel: string
  onRemove: () => void
  compact?: boolean
}) {
  const title = <bdi>{line.name || line.id}</bdi>
  const meta = (
    <span className="t-label t-muted block pt-1">
      <bdi dir="ltr">{line.variant}</bdi> · {line.qty}
    </span>
  )
  const mark = (
    <span className="t-label block pt-1" style={{ color: 'var(--color-sale)' }}>
      {note}
    </span>
  )
  const remove = (
    <button type="button" className="lnk tap t-label t-muted" onClick={onRemove}>
      {removeLabel}
    </button>
  )

  if (compact) {
    return (
      <li className="grid grid-cols-[56px_1fr] items-start gap-4 border-b border-[var(--color-rule)] py-4">
        <span className="tile aspect-square">
          <PhotoBlank compact />
        </span>
        <span className="flex items-start justify-between gap-3">
          <span>
            <span className="t-label block">{title}</span>
            {meta}
            {mark}
          </span>
          {remove}
        </span>
      </li>
    )
  }
  return (
    <li className="grid grid-cols-[88px_1fr] gap-4 border-t border-[var(--color-rule)] py-6 sm:grid-cols-[112px_1fr] sm:gap-6">
      <span className="tile aspect-square">
        <PhotoBlank compact />
      </span>
      <div className="flex flex-col gap-3">
        <div>
          <h2 className="t-label">{title}</h2>
          {meta}
          {mark}
        </div>
        <div>{remove}</div>
      </div>
    </li>
  )
}
