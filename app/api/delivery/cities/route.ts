/**
 * Автокомплит города СДЭК: `GET /api/delivery/cities?q=&country=` →
 * `/delivery/cdek/cities`.
 *
 * Нужен не столько для удобства, сколько для точности: вместе с названием
 * приходит код города, по которому считаются и стоимость доставки, и список
 * пунктов выдачи. По одному названию СДЭК угадывает город сам и иногда не тот.
 */

import { admik, failJson, okJson } from '@/lib/admik'
import type { CdekCity } from '@/lib/checkout'

export const dynamic = 'force-dynamic'

type AdmikCity = { code?: unknown; name?: unknown; region?: unknown; district?: unknown }

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams
  const q = (params.get('q') ?? '').trim().slice(0, 100)
  // Админка сама отвечает пустым списком на запрос короче двух символов —
  // не ходим к ней вовсе, чтобы каждая буква в поле не тратила запрос.
  if (q.length < 2) return okJson([] satisfies CdekCity[])

  // Страна покупателя сужает поиск: СДЭК знает города по всему миру, и без
  // страны «Минск» белоруса оказывается посёлком в России. Коды стран витрины —
  // ISO2, те же, что у СДЭК. Мусор не передаём: админка возьмёт Россию.
  const country = (params.get('country') ?? '').trim().toUpperCase()
  const countryParam = /^[A-Z]{2}$/.test(country) ? `&country_code=${country}` : ''

  const res = await admik<AdmikCity[]>(
    `/delivery/cdek/cities?q=${encodeURIComponent(q)}&limit=12${countryParam}`,
    // Покупатель допечатал город — этот поиск уже не нужен.
    { signal: request.signal },
  )
  if (!res.ok) return failJson(res)

  const cities: CdekCity[] = (Array.isArray(res.data) ? res.data : [])
    .map((c) => ({
      code: Math.trunc(Number(c.code)),
      name: typeof c.name === 'string' ? c.name : '',
      region: typeof c.region === 'string' ? c.region : null,
      // Район различает одноимённые посёлки одного региона (с 04.11.2026, docs/21 §3).
      district: typeof c.district === 'string' && c.district.trim() ? c.district.trim() : null,
    }))
    .filter((c) => Number.isFinite(c.code) && c.code > 0 && c.name)
  return okJson(cities)
}
