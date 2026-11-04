import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { LANG_COOKIE, langPath, preferredLocale } from '@/lib/i18n'

/** Параметры адреса так, как их отдаёт страница Next (`searchParams`). */
export type Query = Record<string, string | string[] | undefined>

/**
 * Перевод адреса без языка на язык посетителя: `/catalog` → `/ru/catalog`.
 *
 * Витрина живёт под `/<язык>/`, а ссылки без языка приходят из писем админки
 * (`/orders/<номер>`), закладок и чужих сайтов — раньше такой адрес отдавал
 * 404. Язык — как на корне сайта: выбранный переключателем (cookie
 * `glass_lang`), иначе по заголовку браузера. Параметры переносятся целиком
 * (`langPath`). Переадресация временная (307): у другого посетителя язык
 * другой. `path` — уже закодированный путь.
 */
export async function redirectToLang(path: string, query: Query): Promise<never> {
  const h = await headers()
  const c = await cookies()
  redirect(langPath(preferredLocale(c.get(LANG_COOKIE)?.value, h.get('accept-language')), path, query))
}

/** Сегменты пути из параметров маршрута — обратно в адрес: Next отдаёт их раскодированными. */
export function joinSegments(segments: readonly string[] | undefined): string {
  return (segments ?? []).map((s) => `/${encodeURIComponent(s)}`).join('')
}
