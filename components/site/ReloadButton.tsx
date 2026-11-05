'use client'

/**
 * «Обновить страницу» — перезагрузка: когда часть каталога не загрузилась,
 * перечитать его можно только заново запросив страницу (пачка 9а+++, М-1).
 * Отдельный клиентский островок: страницы вокруг — серверные.
 */
export function ReloadButton({ label, className = 'btn btn-ghost btn-wide' }: { label: string; className?: string }) {
  return (
    <button type="button" className={className} onClick={() => window.location.reload()}>
      {label}
    </button>
  )
}
