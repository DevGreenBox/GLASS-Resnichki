import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { LANG_COOKIE, preferredLocale } from '@/lib/i18n'

/**
 * Корень сайта. Раньше здесь стоял жёсткий переброс на русскую витрину —
 * покупатель из Дубая попадал на русский с рублями. Теперь язык — выбранный
 * переключателем (cookie, аудит E-12), а не выбран — по заголовку браузера;
 * страна и валюта подставляются в StoreProvider.
 */
export default async function RootPage() {
  const h = await headers()
  const c = await cookies()
  redirect(`/${preferredLocale(c.get(LANG_COOKIE)?.value, h.get('accept-language'))}`)
}
