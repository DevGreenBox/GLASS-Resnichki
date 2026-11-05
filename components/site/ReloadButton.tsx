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
 * - `retryIn` — через сколько секунд от отрисовки истекает срок этой копии
 *   (не больше минуты, `pageRetryIn`): до него кнопка честно говорит
 *   «Обновить можно через N с» и не нажимается. Срок — относительный и
 *   считается по часам браузера от загрузки страницы: часы сервера и
 *   браузера расходятся (пачка 9а5);
 * - после — нажатие сначала обычным запросом страницы (не дольше 5 с)
 *   запускает её перерисовку (протухшую копию Next обновляет в фоне), и
 *   только потом перезагружает: обновлённая копия к этому времени уже готова.
 *
 * Ревалидации по требованию нет намеренно: публичная кнопка «перечитать
 * каталог» без лимита — подарок боту, который сжёг бы ведро ключа витрины.
 * Запрос страницы делает любой посетитель и так, а перерисовку Next запускает
 * не чаще срока копии.
 *
 * Без `retryIn` (динамические корзина и оформление) — просто перезагрузка.
 */
export function ReloadButton({
  label,
  waitLabel,
  retryIn,
  className = 'btn btn-ghost btn-wide',
}: {
  label: string
  /** «Обновить можно через {n} с» — пока не истёк срок копии. */
  waitLabel?: string
  retryIn?: number
  className?: string
}) {
  // До монтирования отсчёта нет: сервер и первая отрисовка в браузере рисуют
  // одно и то же — без него.
  const [left, setLeft] = useState(0)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!retryIn) return
    const until = Date.now() + retryIn * 1000
    const tick = () => {
      const sec = Math.max(0, Math.ceil((until - Date.now()) / 1000))
      setLeft(sec)
      if (sec === 0) clearInterval(id)
    }
    const first = setTimeout(tick, 0)
    const id = setInterval(tick, 1000)
    return () => {
      clearTimeout(first)
      clearInterval(id)
    }
  }, [retryIn])

  const waiting = left > 0 && Boolean(waitLabel)

  return (
    <button
      type="button"
      className={className}
      aria-disabled={waiting || busy ? true : undefined}
      onClick={() => {
        if (waiting || busy) return
        if (!retryIn) {
          window.location.reload()
          return
        }
        setBusy(true)
        // Запрос страницы запускает перерисовку протухшей копии; перезагрузка —
        // когда она, скорее всего, готова. Не ответил за 5 с — всё равно перезагружаем.
        fetch(window.location.href, { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(5000) })
          .catch(() => {})
          .finally(() => setTimeout(() => window.location.reload(), 800))
      }}
    >
      {waiting && waitLabel ? waitLabel.replace('{n}', String(left)) : label}
    </button>
  )
}
