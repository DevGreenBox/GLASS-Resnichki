'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { CONTENT } from '@/lib/content'
import { plural, rateMult, type Locale, formatCurl, formatLength } from '@/lib/i18n'
import { CATEGORIES, curlsOf, knownValues, type Variant } from '@/lib/catalog'
import { useCatalog } from '@/components/CatalogProvider'
import { useStore } from '@/components/StoreProvider'
import { ProductCard } from '@/components/site/ProductCard'
import { SuggestRow } from '@/components/site/SuggestRow'
import { Select } from '@/components/site/Select'
import { BackToList } from '@/components/site/BackToList'
import { CatalogOffline } from '@/components/site/CatalogOffline'
import { searchProducts, matchProduct } from '@/lib/search'

/**
 * Каталог: полоса управления, панель фильтра, сетка.
 *
 * Всё состояние живёт в query-параметрах, а не в useState: ссылка на
 * «ресницы, изгиб D, в наличии, сначала дешевле» должна открываться у другого
 * человека такой же. Отсюда одно правило на весь файл — читаем из URL,
 * пишем `history.replaceState` (не push, чтобы кнопка «назад» не разбирала
 * историю по одному чекбоксу).
 *
 * Не `router.replace`, и это не вкус (З-5). Каталог уже на клиенте, сервер для
 * отбора не нужен, а переход через маршрутизатор — это RSC-запрос на каждую
 * галочку:
 *   • пока он идёт, галочка стоит на старом месте, нажатие выглядит потерянным;
 *   • второе нажатие раньше ответа на первое Next 16.4 считает расхождением
 *     деревьев, а второе расхождение подряд — поводом к полной перезагрузке
 *     (`dispatchRetryDueToTreeMismatch`): панель закрывалась, страница мигала;
 *   • на 16.2 кэш ISR запоминал фильтр запроса, с которого перерисовался, и
 *     переход на этот фильтр не делал ничего (`__PAGE__?{…}`, адрес не менялся).
 * `replaceState` Next подхватывает сам: `useSearchParams` получает новый адрес
 * без сети (документация, раздел Native History API; app-router.js).
 *
 * Фильтр — панель, а не колонка, и на всех экранах одинаково. Колонка
 * занимала 15rem слева от сетки на десктопе: это колонка каталога, отданная
 * под девять чекбоксов, к которым в среднем визите не притрагиваются. Панель
 * забирает столько места, сколько ей нужно, ровно на время выбора, а сетка
 * получает всю ширину — четыре товара в ряд вместо трёх с половиной.
 *
 * Цена этого решения известна: выбранное состояние перестаёт быть видно,
 * пока панель закрыта. Поэтому под полосой стоит ряд снятых фильтров — не
 * украшение, а замена той самой колонки: он показывает, что именно сейчас
 * ограничивает выдачу, и снимает ограничение одним нажатием.
 *
 * Появления (.rise) внутри сетки нет намеренно: карточки перерисовываются на
 * каждый фильтр, и анимация превратилась бы в мигание.
 */

const SORTS = ['popular', 'price-asc', 'price-desc', 'new'] as const
type Sort = (typeof SORTS)[number]

/** Значения по порядку, без повторов: «11 мм» раньше «14 мм», а не по алфавиту. */
const uniq = (xs: string[]) =>
  [...new Set(xs)].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))

/** Крестик снятия фильтра. Рисуется, а не набирается: символ × сидит на
 *  высоте строчных и уезжает вниз относительно прописного текста рядом. */
function Cross() {
  return (
    <svg viewBox="0 0 8 8" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4">
      <path d="M1 1l6 6M7 1l-6 6" />
    </svg>
  )
}

export function CatalogView({
  lang,
  retryIn,
  renderedAt,
}: {
  lang: Locale
  /** Срок этой копии страницы — для «Обновить» в CatalogOffline (`pageRetry`). */
  retryIn?: number
  renderedAt?: number
}) {
  const t = CONTENT[lang]
  const pathname = usePathname()
  const sp = useSearchParams()
  const qs = sp.toString()
  const { products, ok } = useCatalog()
  const { currency, rates } = useStore()
  const sheet = useRef<HTMLDialogElement>(null)

  /* Значения фильтров и границы цены считаются из того, что сейчас в каталоге
     админки: появился артикул с новой длиной — появился и вариант фильтра,
     исчез последний товар с изгибом D — исчез и выбор. Фильтр, предлагающий
     значение, под которое ничего нет, хуже отсутствующего: он обещает выдачу
     и приводит к нулю. «—» значит «в админке не указано» — в выбор не идёт.

     Пересчёт только при смене каталога: внутри страницы он один. */
  const lengthOptions = useMemo(
    () => uniq(products.flatMap((p) => p.variants.map((v) => v.length))).filter((l) => l !== '—'),
    [products],
  )
  const curlOptions = useMemo(() => curlsOf(products), [products])
  const bounds = useMemo(() => {
    const prices = products.map((p) => p.price).filter((v) => v > 0)
    return prices.length
      ? { min: Math.min(...prices), max: Math.max(...prices) }
      : { min: 0, max: 0 }
  }, [products])

  /* ─── Чтение состояния из URL ─────────────────────────────────────────── */
  const category = sp.get('category') ?? 'all'
  /* Адрес живёт дольше ассортимента: длины и изгибы, которых в каталоге уже нет
     (старая ссылка, закладка), не становятся ни плашкой, ни условием отбора. */
  const lengths = knownValues(sp.get('length'), lengthOptions)
  const curls = knownValues(sp.get('curl'), curlOptions)
  const onlyStock = sp.get('stock') === '1'
  const pmin = Number(sp.get('pmin')) || 0
  const pmax = Number(sp.get('pmax')) || 0
  const q = sp.get('q') ?? ''
  const sortParam = sp.get('sort')
  const sort: Sort = (SORTS as readonly string[]).includes(sortParam ?? '')
    ? (sortParam as Sort)
    : 'popular'

  /* Отправная точка записи — адрес, а не строка запроса из отрисовки: нажатие,
     пришедшее раньше следующей отрисовки, иначе стирало бы предыдущее. Но и адресу
     верить нельзя, пока отрисовка догоняет (ревью, С-3): Next при каждом коммите
     пишет в адрес свой canonicalUrl (`HistoryUpdater`), а обновления идут переходом,
     и на медленном телефоне коммит прошлого нажатия приходит после следующего и
     откатывает адрес. Поэтому свои записи помним, пока отрисовка не дойдёт до
     последней. Строка запроса, которой мы не писали, значит, что адрес сменил кто-то
     другой (ссылка раздела, подбор, «назад»): помнить нечего. Запись без изменений
     не делаем: отрисовки за ней нет, и память осталась бы устаревшей. */
  const writes = useRef<string[]>([])
  useEffect(() => {
    if (writes.current.at(-1) === qs || !writes.current.includes(qs)) writes.current = []
  }, [qs])

  const push = useCallback(
    (mutate: (p: URLSearchParams) => void) => {
      const start = writes.current.at(-1) ?? new URLSearchParams(window.location.search).toString()
      const p = new URLSearchParams(start)
      mutate(p)
      const next = p.toString()
      if (next === start) return
      writes.current.push(next)
      window.history.replaceState(null, '', next ? `${pathname}?${next}` : pathname)
    },
    [pathname],
  )

  const setParam = useCallback(
    (key: string, value: string) =>
      push((p) => {
        if (value) p.set(key, value)
        else p.delete(key)
      }),
    [push],
  )

  const toggle = (key: 'length' | 'curl', value: string) =>
    push((p) => {
      const current = knownValues(p.get(key), key === 'length' ? lengthOptions : curlOptions)
      const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value]
      if (next.length > 0) p.set(key, next.join(','))
      else p.delete(key)
    })

  /* ─── Поиск с задержкой ───────────────────────────────────────────────
     Поле держит свой текст, в URL он уходит через 250 мс после последней
     буквы. `committed` отличает наш собственный переход от внешнего
     (кнопка «назад», сброс) — иначе поле и URL зациклились бы друг на друге. */
  const [term, setTerm] = useState(q)
  const committed = useRef(q)
  const pending = term !== q

  useEffect(() => {
    if (committed.current !== q) {
      committed.current = q
      setTerm(q)
    }
  }, [q])

  useEffect(() => {
    if (term === q) return
    const id = setTimeout(() => {
      committed.current = term
      setParam('q', term)
    }, 250)
    return () => clearTimeout(id)
  }, [term, q, setParam])

  const reset = () => {
    committed.current = ''
    setTerm('')
    push((p) => [...p.keys()].forEach((k) => p.delete(k)))
  }

  /* Не больше шести строк — дальше это уже сетка ниже, а не подсказка. */
  const [focused, setFocused] = useState(false)
  const suggest = useMemo(
    () => (focused ? searchProducts(products, term, lang, 6) : []),
    [focused, term, lang, products],
  )

  /* ─── Отбор и сортировка ──────────────────────────────────────────────
     Длина, изгиб и наличие проверяются на одном варианте, а не по товару
     целиком: «12 мм + изгиб D + в наличии» должно означать, что такой SKU
     действительно существует. */
  const found = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase(lang)
    const okVariant = (v: Variant) =>
      (lengths.length === 0 || lengths.includes(v.length)) &&
      (curls.length === 0 || curls.includes(v.curl)) &&
      (!onlyStock || v.inStock)

    const list = products.filter(
      (p) =>
        (category === 'all' || p.category === category) &&
        (pmin === 0 || p.price >= pmin) &&
        (pmax === 0 || p.price <= pmax) &&
        matchProduct(p, needle, lang) &&
        p.variants.some(okVariant),
    )

    switch (sort) {
      case 'price-asc':
        return list.sort((a, b) => a.price - b.price)
      case 'price-desc':
        return list.sort((a, b) => b.price - a.price)
      // Даты у товара нет, поэтому «новинки» — это плашка new, дальше обычный порядок.
      case 'new':
        return list.sort(
          (a, b) => Number(b.badge === 'new') - Number(a.badge === 'new') || a.rank - b.rank,
        )
      default:
        return list.sort((a, b) => a.rank - b.rank)
    }
    // Списки length/curl — новые массивы на каждый рендер, поэтому в
    // зависимостях стоит строка запроса: она меняется ровно тогда же.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, qs, products])

  /* ─── Цена в выбранной валюте ─────────────────────────────────────────
     В URL диапазон всегда в рублях — базовой валюте прайса, иначе ссылка
     значила бы разное у покупателя в Москве и в Дубае. В поле показываем
     пересчёт, курс тот же, что у цен. */
  const rate = rateMult(currency, rates)
  const toView = (rub: number) => Math.round(rub * rate)
  const toRub = (view: number) => Math.round(view / rate)

  /* ─── Снятые фильтры ──────────────────────────────────────────────────
     Один список на все виды ограничений: у каждого есть подпись и способ
     себя снять. Категория сюда не попадает — она стоит рядом с заголовком
     раздела отдельным рядом и снимается там.
     В списке не функции, а что снимать: запись адреса трогает ref, а функция с
     ref-ом внутри списка, который читает отрисовка, — ошибка `react-hooks/refs`
     (eslint-config-next 16.4). */
  const active: {
    key: string
    label: string
    /** Значение длины или изгиба; без него снимается параметр `key`. */
    value?: readonly ['length' | 'curl', string]
  }[] = [
    ...(q ? [{ key: 'q', label: `«${q}»` }] : []),
    ...lengths.map((l) => ({
      key: `length-${l}`,
      label: formatLength(l, lang),
      value: ['length', l] as const,
    })),
    ...curls.map((c) => ({
      key: `curl-${c}`,
      label: formatCurl(c, lang),
      value: ['curl', c] as const,
    })),
    ...(onlyStock ? [{ key: 'stock', label: t.catalog.inStock }] : []),
    ...(pmin ? [{ key: 'pmin', label: `${t.catalog.from} ${toView(pmin)}` }] : []),
    ...(pmax ? [{ key: 'pmax', label: `${t.catalog.to} ${toView(pmax)}` }] : []),
  ]
  const drop = (f: (typeof active)[number]) => {
    if (f.value) return toggle(f.value[0], f.value[1])
    if (f.key === 'q') {
      committed.current = ''
      setTerm('')
    }
    setParam(f.key, '')
  }

  const dirty = qs.length > 0

  const field = 'w-full border-b border-[var(--color-rule-ink)] bg-transparent py-2 outline-offset-4'
  const box = 'h-4 w-4 shrink-0 accent-[var(--color-ink)]'

  const filters = (
    <div className="flex flex-col gap-8">
      <fieldset>
        <legend className="t-label">{t.catalog.category}</legend>
        <div className="mt-3 flex flex-col gap-2">
          {(['all', ...CATEGORIES] as const).map((c) => (
            <label key={c} className="flex items-center gap-3">
              <input
                type="radio"
                name="category"
                className={box}
                checked={category === c}
                onChange={() => setParam('category', c === 'all' ? '' : c)}
              />
              <span className="t-label">{c === 'all' ? t.home.all : t.nav[c]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {/* Длина и изгиб — числа, и выбирать их удобнее строкой значений, чем
          столбиком чекбоксов: в панели шириной 30rem они встают в три ряда
          вместо девяти строк. */}
      {lengthOptions.length ? (
      <fieldset>
        <legend className="t-label">{t.catalog.length}</legend>
        <div className="mt-3 flex flex-wrap gap-2">
          {lengthOptions.map((l) => (
            <button
              key={l}
              type="button"
              className="chip"
              aria-pressed={lengths.includes(l)}
              onClick={() => toggle('length', l)}
            >
              {formatLength(l, lang)}
            </button>
          ))}
        </div>
      </fieldset>
      ) : null}

      {curlOptions.length ? (
      <fieldset>
        <legend className="t-label">{t.catalog.curl}</legend>
        <div className="mt-3 flex flex-wrap gap-2">
          {curlOptions.map((c) => (
            <button
              key={c}
              type="button"
              className="chip"
              aria-pressed={curls.includes(c)}
              onClick={() => toggle('curl', c)}
            >
              {c}
            </button>
          ))}
        </div>
      </fieldset>
      ) : null}

      {/* Границы совпали (один товар в каталоге или цен нет вовсе) — диапазон
          ничего не отбирает. Показывать поле, которое заведомо ничего не
          делает, хуже, чем не показывать: оно обещает работу. Разойдутся
          границы — фильтр вернётся сам. */}
      {bounds.max > bounds.min ? (
      <fieldset>
        <legend className="t-label">{`${t.catalog.price}, ${currency}`}</legend>
        {/* Значение уходит в URL по потере фокуса, а не на каждую цифру:
            иначе «2490» означало бы четыре разных фильтра подряд. */}
        <div className="mt-3 flex items-end gap-4">
          {(
            [
              ['pmin', t.catalog.from, pmin, bounds.min],
              ['pmax', t.catalog.to, pmax, bounds.max],
            ] as const
          ).map(([key, label, value, bound]) => (
            <label key={key} className="flex-1">
              <span className="t-label t-muted">{label}</span>
              <input
                key={`${key}-${value}-${currency}`}
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                defaultValue={value ? toView(value) : ''}
                placeholder={String(toView(bound))}
                className={`${field} t-nav tabular-nums`}
                onBlur={(e) =>
                  setParam(key, e.target.value ? String(toRub(Number(e.target.value))) : '')
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                }}
              />
            </label>
          ))}
        </div>
      </fieldset>
      ) : null}

      <label className="flex items-center gap-3">
        <input
          type="checkbox"
          className={box}
          checked={onlyStock}
          onChange={(e) => setParam('stock', e.target.checked ? '1' : '')}
        />
        <span className="t-label">{t.catalog.inStock}</span>
      </label>
    </div>
  )

  return (
    <>
      <div className="filter-bar on-ink">
        {/* Две строки на телефоне и одна на десктопе, без дублирования
            разметки: `sm:contents` растворяет обёртки, и четыре элемента
            становятся прямыми детьми полосы. Порядок на широком экране
            задаётся order, а не перестановкой в разметке, — иначе тот же
            блок пришлось бы писать дважды. */}
        <div className="wrap flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:gap-x-6 sm:py-3">
          <div className="sm:contents">
            {/* Поиск занимает всю первую строку: подсказка «название, длина,
                изгиб» длиннее половины экрана, и рядом с ней обрезалось
                и поле, и то, что стояло справа. Число найденного
                уехало во вторую строку, к фильтру и сортировке — там оно и
                читается как итог их работы. */}
            <div className="relative order-1 min-w-0 flex-1 sm:max-w-sm sm:flex-none sm:basis-64">
              <label className="block">
                <span className="sr-only">{t.nav.search}</span>
                <input
                  type="search"
                  value={term}
                  onChange={(e) => setTerm(e.target.value)}
                  onFocus={() => setFocused(true)}
                  onBlur={() => setTimeout(() => setFocused(false), 120)}
                  placeholder={curlOptions.length > 0 ? t.nav.searchHint : t.nav.searchHintShort}
                  className={`${field} t-nav`}
                />
              </label>

              {/* Подсказки перекрывают сетку, а не раздвигают её: полоса
                  липкая, и рост её высоты сдвигал бы весь каталог под ней. */}
              {suggest.length > 0 ? (
                <ul
                  className="absolute inset-x-0 top-full z-10 max-h-[60dvh] overflow-y-auto border border-[var(--color-rule)] bg-[var(--color-paper)]"
                  aria-label={t.search.suggestions}
                >
                  {suggest.map((p) => (
                    <li key={p.id} className="border-b border-[var(--color-rule)] last:border-b-0">
                      <Link href={`/${lang}/product/${p.slug}`} className="block px-3">
                        <SuggestRow product={p} lang={lang} />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>

          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 sm:contents">
            <button
              type="button"
              className="t-nav tap order-2 shrink-0 border border-current px-3 sm:px-4"
              onClick={() => sheet.current?.showModal()}
            >
              {t.catalog.filters}
              {active.length ? <span className="ms-2 tabular-nums">{active.length}</span> : null}
            </button>

            <div className="order-3 min-w-0">
              <Select
                label={t.catalog.sort}
                labelHidden="mobile"
                value={sort}
                onChange={(v) => setParam('sort', v === 'popular' ? '' : v)}
                options={[
                  { value: 'popular', label: t.catalog.sortPopular },
                  { value: 'price-asc', label: t.catalog.sortPriceUp },
                  { value: 'price-desc', label: t.catalog.sortPriceDown },
                  { value: 'new', label: t.catalog.sortNew },
                ]}
              />
            </div>

            <p
              className="t-label order-4 ms-auto shrink-0 tabular-nums"
              aria-live="polite"
              aria-busy={pending}
            >
              {pending ? `${t.nav.search}…` : plural(found.length, lang, t.catalog.items)}
            </p>
          </div>
        </div>

        {active.length ? (
          <div className="wrap flex flex-wrap items-center gap-2 border-t border-[var(--color-rule-ink)] py-3">
            <span className="t-label t-muted me-2">{t.catalog.active}</span>
            {active.map((f) => (
              <button
                key={f.key}
                type="button"
                className="chip-active"
                onClick={() => drop(f)}
                aria-label={`${t.catalog.removeFilter}: ${f.label}`}
              >
                {f.label}
                <Cross />
              </button>
            ))}
            <button type="button" className="lnk t-label tap-sm ms-2" onClick={reset}>
              {t.catalog.reset}
            </button>
          </div>
        ) : null}
      </div>

      {/* Разделы каталога не уводят на отдельные страницы, а подводят к этой
          же сетке — и оставляют человека внизу длинного списка. Кнопка
          возвращает к его началу, где стоят и заголовок, и фильтр. */}
      <BackToList label={t.catalog.toList} />

      <div className="wrap anchor-grid pt-10" id="catalog">
        <h2 className="sr-only">{t.catalog.found}</h2>

        {found.length > 0 ? (
          <div
            className="grid grid-cols-12 content-start gap-x-[var(--col-gap)] gap-y-12"
            style={{
              opacity: pending ? 0.5 : 1,
              transition: 'opacity var(--dur-fast) var(--ease-brand)',
            }}
          >
            {found.map((p, i) => (
              <div key={p.id} className="col-span-6 md:col-span-4 lg:col-span-3">
                <ProductCard
                  product={p}
                  lang={lang}
                  priority={i < 4}
                  sizes="(max-width: 768px) 50vw, (max-width: 1024px) 33vw, 22vw"
                />
              </div>
            ))}
          </div>
        ) : !ok ? (
          /* Каталог не прочитан — это не «ничего не нашлось»: сбрасывать
             фильтры бесполезно, и кнопки сброса здесь нет. */
          <CatalogOffline lang={lang} retryIn={retryIn} renderedAt={renderedAt} />
        ) : (
          <div className="border-t border-[var(--color-rule)] py-20 text-center">
            <p className="t-h3">{t.catalog.empty}</p>
            <p className="t-label t-muted mx-auto mt-4 max-w-xs">{t.catalog.emptyHint}</p>
            <button type="button" className="btn btn-ghost mt-8" onClick={reset} disabled={!dirty}>
              {t.catalog.reset}
            </button>
          </div>
        )}
      </div>

      {/* Панель фильтра. Закрывается по Esc (нативно), нажатием вне карточки
          и кнопкой «Показать». Выбор применяется сразу, поэтому «Показать» —
          это закрыть панель, а не подтвердить: отменять нечего. */}
      <dialog
        ref={sheet}
        aria-label={t.catalog.filters}
        onClick={(e) => {
          if (e.target === sheet.current) sheet.current?.close()
        }}
        className="drawer"
      >
        <div className="flex h-full max-h-[88dvh] flex-col lg:max-h-none">
          <div className="flex items-center justify-between border-b border-[var(--color-rule)] px-[var(--gutter)] py-4 lg:px-8">
            <h2 className="t-label">{t.catalog.filters}</h2>
            <button type="button" className="t-nav lnk py-2" onClick={() => sheet.current?.close()}>
              {t.nav.close}
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-[var(--gutter)] py-6 lg:px-8">
            {filters}
          </div>

          <div className="safe-bottom flex items-center gap-4 border-t border-[var(--color-rule)] px-[var(--gutter)] pt-4 lg:px-8 lg:pb-6">
            <button type="button" className="btn flex-1" onClick={() => sheet.current?.close()}>
              {`${t.catalog.apply} (${found.length})`}
            </button>
            <button
              type="button"
              className="lnk t-label tap-sm disabled:pointer-events-none disabled:opacity-40"
              onClick={reset}
              disabled={!dirty}
            >
              {t.catalog.reset}
            </button>
          </div>
        </div>
      </dialog>
    </>
  )
}
