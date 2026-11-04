import { LOCALES, type Locale } from '@/lib/i18n'
import { Footer } from '@/components/site/Footer'
import { NotFoundView } from '@/components/site/NotFoundView'

/**
 * Ненайденная страница внутри витрины: снятый товар (`notFound()` карточки),
 * опечатка в адресе под языком (`app/[lang]/[...missing]`).
 *
 * Язык — языка адреса, а не по умолчанию (аудит E-11): not-found.tsx не
 * получает params, и язык берёт клиентское тело из параметров маршрута
 * (`NotFoundView`). Подвал серверный — он идёт готовым на каждом языке, и тело
 * показывает свой: страница редкая, а лишние два подвала в ответе дешевле,
 * чем русский подвал на арабской 404.
 */
export default function NotFound() {
  const footers = Object.fromEntries(LOCALES.map((l) => [l, <Footer key={l} lang={l} />])) as Record<
    Locale,
    React.ReactNode
  >
  return <NotFoundView footers={footers} />
}
