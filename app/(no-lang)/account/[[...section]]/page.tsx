import { joinSegments, redirectToLang, type Query } from '@/lib/lang-redirect'

/**
 * `/account` без языка → «Мои заказы» на языке посетителя (`redirectToLang`).
 * Старые разделы (`/account/orders`) уходят под язык как есть, а там их
 * переводит на «Мои заказы» сама страница.
 */
export default async function AccountNoLang({
  params,
  searchParams,
}: {
  params: Promise<{ section?: string[] }>
  searchParams: Promise<Query>
}) {
  const { section } = await params
  return redirectToLang(`/account${joinSegments(section)}`, await searchParams)
}
