'use client'

import { useId, useState } from 'react'
import { CONTENT } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import type { CdekPvz } from '@/lib/checkout'
import { PVZ_PAGE, PVZ_SEARCH_FROM, pvzView } from '@/lib/checkout-delivery'
import { Choice } from '@/components/site/Choice'

/**
 * Пункты выдачи города: поиск по адресу, первые `PVZ_PAGE` и «Показать ещё».
 *
 * В Москве у СДЭК 512 пунктов, в Краснодаре 112 (живая проверка 04.11.2026),
 * и искать свой прокруткой рамки в пять строк было нельзя. Поиск — по словам
 * в любом порядке: улица, индекс, метро, если СДЭК написал его в названии
 * пункта (правило — lib/checkout-delivery, `filterPoints`). Выбранный пункт
 * виден всегда, даже если поиск его скрыл.
 *
 * Карточка пункта на 390 px укладывается в ширину: адрес во всю строку, тип и
 * часы — строкой под ним, с переносом. Адрес и часы СДЭК пишет по-русски, и в
 * арабской витрине они изолированы (`<bdi>`): иначе индекс «109451,» уезжал в
 * конец строки.
 *
 * Состояние поиска живёт, пока не сменился город: родитель задаёт `key` по
 * коду города, и в новом городе поиск пуст, а показ — с первой страницы.
 *
 * `co-pvz` — у первой радиокнопки списка: туда уходит фокус по «Оформить»,
 * если пункт не выбран. Поиск ничего не нашёл — у строки поиска.
 */
export function PvzList({
  lang,
  points,
  value,
  onPick,
  labelId,
}: {
  lang: Locale
  points: CdekPvz[]
  /** Код выбранного пункта или пусто. */
  value: string
  onPick: (code: string) => void
  /** Подпись группы — «Пункт выдачи» над списком. */
  labelId: string
}) {
  const c = CONTENT[lang].checkout
  const listId = useId()
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PVZ_PAGE)
  const view = pvzView({ points, query, shown, chosen: value })
  const searching = query.trim() !== ''

  const status = searching
    ? view.found
      ? c.pvzFound.replace('{n}', String(view.found))
      : c.pvzNone
    : view.rest
      ? c.pvzShown.replace('{shown}', String(view.found - view.rest)).replace('{total}', String(view.found))
      : ''

  return (
    <div className="mt-2">
      {points.length >= PVZ_SEARCH_FROM ? (
        <input
          id={view.list.length ? undefined : 'co-pvz'}
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            // Новый запрос — снова с первой страницы.
            setShown(PVZ_PAGE)
          }}
          // Enter ищет, а не отправляет заказ: список и так фильтруется на ходу.
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault()
          }}
          enterKeyHint="search"
          autoComplete="off"
          placeholder={c.pvzSearchHint}
          aria-label={c.pvzSearch}
          aria-controls={listId}
          className="inp t-nav mb-3"
        />
      ) : null}
      {view.list.length ? (
        <div
          id={listId}
          className="flex max-h-72 flex-col gap-px overflow-y-auto"
          role="group"
          aria-labelledby={labelId}
        >
          {view.list.map((point, i) => (
            <Choice
              key={point.code}
              name="co-pvz"
              id={i === 0 ? 'co-pvz' : undefined}
              checked={value === point.code}
              onChange={() => onPick(point.code)}
              title={<bdi className="leading-snug">{point.address}</bdi>}
              hint={pointNote(point, c.pvzKind)}
            />
          ))}
        </div>
      ) : null}
      {/* Сколько нашлось — вслух: список под строкой поиска меняется молча. */}
      <p className="t-label t-muted pt-2" aria-live="polite">
        {status}
      </p>
      {view.rest ? (
        <button type="button" className="lnk tap t-label" onClick={() => setShown((n) => n + PVZ_PAGE)}>
          {c.pvzMore.replace('{n}', String(Math.min(PVZ_PAGE, view.rest)))}
        </button>
      ) : null}
    </div>
  )
}

/** Тип и часы пункта строкой под адресом; нечего сказать — строки нет. */
function pointNote(point: CdekPvz, kinds: { pvz: string; postamat: string }): React.ReactNode {
  const kind = point.kind ? kinds[point.kind] : null
  if (!kind && !point.workTime) return undefined
  return (
    <>
      {kind}
      {kind && point.workTime ? ' · ' : null}
      {point.workTime ? <bdi>{point.workTime}</bdi> : null}
    </>
  )
}
