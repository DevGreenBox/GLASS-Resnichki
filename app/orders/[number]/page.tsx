import { redirectToLang, type Query } from '@/lib/lang-redirect'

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
 *
 * Так же устроены адреса без языка `/catalog`, `/cart`, `/checkout`,
 * `/account`, `/events`, `/info/*` — общий перевод в `lib/lang-redirect`.
 */
export default async function OrderRedirect({
  params,
  searchParams,
}: {
  params: Promise<{ number: string }>
  searchParams: Promise<Query>
}) {
  const { number } = await params
  return redirectToLang(`/orders/${encodeURIComponent(number)}`, await searchParams)
}
