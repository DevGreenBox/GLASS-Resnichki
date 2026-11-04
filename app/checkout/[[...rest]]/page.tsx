import { joinSegments, redirectToLang, type Query } from '@/lib/lang-redirect'

/** `/checkout` (и `/checkout/done`) без языка → то же на языке посетителя (`redirectToLang`). */
export default async function CheckoutNoLang({
  params,
  searchParams,
}: {
  params: Promise<{ rest?: string[] }>
  searchParams: Promise<Query>
}) {
  const { rest } = await params
  return redirectToLang(`/checkout${joinSegments(rest)}`, await searchParams)
}
