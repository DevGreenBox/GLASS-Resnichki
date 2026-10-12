import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { isLocale } from '@/lib/i18n'
import { isAuthed } from '@/lib/admin-auth'
import { getPosts } from '@/lib/blog'
import { AdminLogin } from '@/components/site/AdminLogin'
import { BlogAdmin } from '@/components/site/BlogAdmin'

/**
 * Встроенная админка блога.
 *
 * Без шапки и футера: это рабочее место, а не страница витрины, и навигация
 * магазина здесь только отвлекает. Язык в адресе остаётся, потому что
 * страница живёт внутри `[lang]` — но интерфейс редактора русский, им
 * пользуется один человек.
 *
 * Развилка «вход или редактор» решается на сервере, а не в браузере: пока
 * сессии нет, разметка редактора и записи блога в ответ не попадают вообще.
 * Проверить cookie на клиенте значило бы сначала отдать их всем.
 *
 * `force-dynamic` обязателен: страница зависит от cookie, а на статической
 * её отдали бы из кэша — первому вошедшему с правами, а потом всем.
 */
export const dynamic = 'force-dynamic'

/* Рабочее место в поиске не нужно. Caddy на боевом домене ставит noindex всему
   сайту, но заголовок страницы — это её собственное свойство, а не настройка
   прокси, и переживёт смену схемы отдачи.

   `absolute` отменяет шаблон `%s — GLASS` из корневого layout: со шаблоном
   в заголовке окна выходило «Админка — GLASS — GLASS». */
export const metadata: Metadata = {
  title: { absolute: 'Админка — GLASS' },
  robots: { index: false, follow: false },
}

export default async function AdminPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()

  if (!(await isAuthed())) {
    return (
      <main id="main">
        <AdminLogin />
      </main>
    )
  }

  /* Записи из файла, а не из Admik: редактор правит именно файл, и показывать
     ему чужой источник — значит дать сохранить поверх своего то, что пришло
     из админки Admik. */
  const posts = await getPosts()

  return (
    <main id="main">
      <BlogAdmin initialPosts={posts} />
    </main>
  )
}
