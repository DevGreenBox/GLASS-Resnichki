import { redirectToLang, type Query } from '@/lib/lang-redirect'

/** `/cart` без языка → корзина на языке посетителя (`redirectToLang`). */
export default async function CartNoLang({ searchParams }: { searchParams: Promise<Query> }) {
  return redirectToLang('/cart', await searchParams)
}
