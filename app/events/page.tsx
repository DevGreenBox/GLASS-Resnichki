import { redirectToLang, type Query } from '@/lib/lang-redirect'

/** `/events` без языка → блог на языке посетителя (`redirectToLang`). */
export default async function EventsNoLang({ searchParams }: { searchParams: Promise<Query> }) {
  return redirectToLang('/events', await searchParams)
}
