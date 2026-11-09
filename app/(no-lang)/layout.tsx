import type { ReactNode } from 'react'

/**
 * Корневой макет адресов без языка: `/`, `/catalog`, `/cart`, `/checkout`,
 * `/account`, `/events`, `/info/*`, `/orders/*`.
 *
 * Эти страницы ничего не рисуют, они только переводят посетителя на его язык
 * (lib/lang-redirect): ответ — 307 с адресом. Но языковой макет
 * `app/[lang]/layout` над ними не стоит, а Next 16.4 (Turbopack) не собирает
 * страницу без корневого макета: «doesn't have a root layout». Next 16.2 такое
 * пропускал. Группа `(no-lang)` на адреса не влияет, а в `app-paths-manifest`
 * страницы теперь записаны с ней: `/(no-lang)/cart/page`.
 *
 * Общий `app/layout` здесь нельзя: он лёг бы и над `app/[lang]/layout`, у
 * которого свои `<html lang dir>`.
 */
export default function NoLangLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  )
}
