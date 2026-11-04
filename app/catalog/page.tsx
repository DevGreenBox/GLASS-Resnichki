import { redirectToLang, type Query } from '@/lib/lang-redirect'

/** `/catalog` без языка → каталог на языке посетителя, с фильтрами (`redirectToLang`). */
export default async function CatalogNoLang({ searchParams }: { searchParams: Promise<Query> }) {
  return redirectToLang('/catalog', await searchParams)
}
