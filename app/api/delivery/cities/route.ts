/**
 * Автокомплит города СДЭК: `GET /api/delivery/cities?q=` → `/delivery/cdek/cities`.
 *
 * Нужен не столько для удобства, сколько для точности: вместе с названием
 * приходит код города, по которому считаются и стоимость доставки, и список
 * пунктов выдачи. По одному названию СДЭК угадывает город сам и иногда не тот.
 */

import { admik, failJson, okJson } from '@/lib/admik'
import type { CdekCity } from '@/lib/checkout'

export const dynamic = 'force-dynamic'

type AdmikCity = { code?: unknown; name?: unknown; region?: unknown }

export async function GET(request: Request): Promise<Response> {
  const q = (new URL(request.url).searchParams.get('q') ?? '').trim().slice(0, 100)
  // Админка сама отвечает пустым списком на запрос короче двух символов —
  // не ходим к ней вовсе, чтобы каждая буква в поле не тратила запрос.
  if (q.length < 2) return okJson([] satisfies CdekCity[])

  const res = await admik<AdmikCity[]>(`/delivery/cdek/cities?q=${encodeURIComponent(q)}&limit=12`)
  if (!res.ok) return failJson(res)

  const cities: CdekCity[] = (Array.isArray(res.data) ? res.data : [])
    .map((c) => ({
      code: Math.trunc(Number(c.code)),
      name: typeof c.name === 'string' ? c.name : '',
      region: typeof c.region === 'string' ? c.region : null,
    }))
    .filter((c) => Number.isFinite(c.code) && c.code > 0 && c.name)
  return okJson(cities)
}
