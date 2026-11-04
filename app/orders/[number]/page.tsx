import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { LANG_COOKIE, preferredLocale } from '@/lib/i18n'

/**
 * Статус заказа без языкового префикса: `/orders/<номер>?token=<ключ>`.
 *
 * Ровно такую ссылку админка ставит в письме покупателю — это конвенция
 * платформы (docs/21 §7), и переписать её на витрине нельзя: письма уже
 * отправлены. Витрина живёт под `/<язык>/`, поэтому здесь только перевод
 * покупателя на его язык.
 *
 * Параметры адреса переносятся целиком: без них переход потерял бы ключ
 * доступа, и страница статуса сказала бы «заказ не найден» — ровно тому
 * покупателю, который пришёл по правильной ссылке.
 *
 * Язык — как на корне сайта: выбранный переключателем (cookie), иначе по
 * заголовку браузера. Сервер не знает, на каком языке заказ оформляли, — в
 * заказе админки языка нет, а браузер помнит его в localStorage, которого
 * здесь не видно. Если помнит, страница заказа сама переведёт на язык заказа
 * (`orderLang`, OrderStatusView).
 */
export default async function OrderRedirect({
  params,
  searchParams,
}: {
  params: Promise<{ number: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { number } = await params
  const query = await searchParams
  const h = await headers()
  const c = await cookies()
  const lang = preferredLocale(c.get(LANG_COOKIE)?.value, h.get('accept-language'))

  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === 'string') search.set(key, value)
    else if (Array.isArray(value) && value[0]) search.set(key, value[0])
  }

  redirect(`/${lang}/orders/${encodeURIComponent(number)}${search.size ? `?${search}` : ''}`)
}
