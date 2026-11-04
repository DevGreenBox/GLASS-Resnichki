/**
 * Автокомплит города СДЭК: `GET /api/delivery/cities?q=&country=` →
 * `/delivery/cdek/cities`.
 *
 * Нужен не столько для удобства, сколько для точности: вместе с названием
 * приходит код города, по которому считаются и стоимость доставки, и список
 * пунктов выдачи. По одному названию СДЭК угадывает город сам и иногда не тот.
 *
 * Ответы держим в памяти 10 минут по (страна, запрос) — lib/ttl-cache: одни и
 * те же «Москва», «Краснодар» набирают все, а каждый промах — запрос к
 * админке под общим ключом и к СДЭК (аудит D-04). Отказ в кэш не попадает.
 */

import { admik, failJson, okJson, overLimit, type AdmikResult } from '@/lib/admik'
import type { CdekCity } from '@/lib/checkout'
import { CITY_HINTS_MAX, CITY_HINTS_TTL_MS, TtlCache, filledOk, hintsKey } from '@/lib/ttl-cache'

export const dynamic = 'force-dynamic'

type AdmikCity = { code?: unknown; name?: unknown; region?: unknown; district?: unknown }

const HINTS = new TtlCache<AdmikResult<CdekCity[]>>(CITY_HINTS_TTL_MS, CITY_HINTS_MAX)

export async function GET(request: Request): Promise<Response> {
  // Лимит по IP — до кэша: и попадание в кэш стоит процессора.
  const over = overLimit(request, 'cities')
  if (over) return over

  const params = new URL(request.url).searchParams
  const q = (params.get('q') ?? '').trim().slice(0, 100)
  // Админка сама отвечает пустым списком на запрос короче двух символов —
  // не ходим к ней вовсе, чтобы каждая буква в поле не тратила запрос.
  if (q.length < 2) return okJson([] satisfies CdekCity[])

  // Страна покупателя сужает поиск: СДЭК знает города по всему миру, и без
  // страны «Минск» белоруса оказывается посёлком в России. Коды стран витрины —
  // ISO2, те же, что у СДЭК. Мусор не передаём: админка возьмёт Россию.
  const country = (params.get('country') ?? '').trim().toUpperCase()
  const known = /^[A-Z]{2}$/.test(country) ? country : ''
  const countryParam = known ? `&country_code=${known}` : ''

  const res = await HINTS.load(
    hintsKey(known, q),
    async (): Promise<AdmikResult<CdekCity[]>> => {
      const r = await admik<AdmikCity[]>(
        `/delivery/cdek/cities?q=${encodeURIComponent(q)}&limit=12${countryParam}`,
        // Покупатель допечатал город — этот поиск уже не нужен.
        { signal: request.signal },
      )
      return r.ok ? { ...r, data: toCities(r.data) } : r
    },
    filledOk,
  )
  if (!res.ok) return failJson(res)
  return okJson(res.data)
}

function toCities(data: AdmikCity[] | null): CdekCity[] {
  return (Array.isArray(data) ? data : [])
    .map((c) => ({
      code: Math.trunc(Number(c.code)),
      name: typeof c.name === 'string' ? c.name : '',
      region: typeof c.region === 'string' ? c.region : null,
      // Район различает одноимённые посёлки одного региона (с 04.11.2026, docs/21 §3).
      district: typeof c.district === 'string' && c.district.trim() ? c.district.trim() : null,
    }))
    .filter((c) => Number.isFinite(c.code) && c.code > 0 && c.name)
}
