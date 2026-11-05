'use client'

import { useEffect, useState } from 'react'

/**
 * «Обновить страницу», когда часть каталога не загрузилась (пачка 9а+++, М-1).
 *
 * На кэшируемой странице (карточка товара, избранное) простая перезагрузка
 * выглядела мёртвой (пачка 9а4): до конца срока ISR-копии (15–60 с, лимит —
 * до `Retry-After`) сервер отдаёт ту же страницу, а первая перезагрузка после
 * срока — ещё протухшую, и только она запускает перерисовку. Поэтому:
 *
 * - `retryAt` — когда истекает срок этой копии (мс, часы сервера): до него
 *   кнопка честно говорит «Обновить через N с» и не нажимается;
 * - после — нажатие сначала обычным запросом страницы запускает её
 *   перерисовку (протухшую копию Next обновляет в фоне), и только потом
 *   перезагружает: обновлённая копия к этому времени уже готова.
 *
 * Ревалидации по требованию нет намеренно: публичная кнопка «перечитать
 * каталог» без лимита — подарок боту, который сжёг бы ведро ключа витрины.
 * Запрос страницы делает любой посетитель и так, а перерисовку Next запускает
 * не чаще срока копии.
 *
 * Без `retryAt` (динамические корзина и оформление) — просто перезагрузка.
 */
export function ReloadButton({
  label,
  waitLabel,
  retryAt,
  className = 'btn btn-ghost btn-wide',
}: {
  label: string
  /** «Обновить через {n} с» — пока не истёк срок копии. */
  waitLabel?: string
  retryAt?: number
  className?: string
}) {
  // До монтирования времени нет: сервер и первая отрисовка в браузере
  // рисуют одно и то же — без отсчёта.
  const [now, setNow] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!retryAt) return
    const tick = () => {
      setNow(Date.now())
      if (Date.now() >= retryAt) clearInterval(id)
    }
    const first = setTimeout(tick, 0)
    const id = setInterval(tick, 1000)
    return () => {
      clearTimeout(first)
      clearInterval(id)
    }
  }, [retryAt])

  const wait = retryAt && now !== null ? Math.max(0, Math.ceil((retryAt - now) / 1000)) : 0
  const waiting = wait > 0 && Boolean(waitLabel)

  return (
    <button
      type="button"
      className={className}
      aria-disabled={waiting || busy ? true : undefined}
      onClick={() => {
        if (waiting || busy) return
        if (!retryAt) {
          window.location.reload()
          return
        }
        setBusy(true)
        // Запрос страницы запускает перерисовку протухшей копии; перезагрузка —
        // когда она, скорее всего, готова.
        fetch(window.location.href, { cache: 'no-store', credentials: 'same-origin' })
          .catch(() => {})
          .finally(() => setTimeout(() => window.location.reload(), 800))
      }}
    >
      {waiting && waitLabel ? waitLabel.replace('{n}', String(wait)) : label}
    </button>
  )
}
