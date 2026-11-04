import { redirectToLang, type Query } from '@/lib/lang-redirect'

/**
 * `/info/<страница>` без языка → та же страница на языке посетителя
 * (`redirectToLang`). Несуществующая ответит 404 уже на его языке.
 */
export default async function InfoNoLang({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<Query>
}) {
  const { slug } = await params
  return redirectToLang(`/info/${encodeURIComponent(slug)}`, await searchParams)
}
