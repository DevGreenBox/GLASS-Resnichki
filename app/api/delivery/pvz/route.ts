/**
 * Пункты выдачи СДЭК: `GET /api/delivery/pvz?city_code=` → `/delivery/cdek/pvz`.
 *
 * Код города обязателен — это требование админки, и оно разумное: список ПВЗ
 * по всей стране бессмыслен и тяжёл. Поэтому пункт выдачи на витрине можно
 * выбрать только после города.
 *
 * Постаматы — в списке вместе с пунктами: с 04.11.2026 админка узнаёт тип
 * пункта у СДЭК по коду и постамат считает и оформляет своим тарифом (368
 * «склад-постамат», docs/21 §3). Цена до постамата — из расчёта корзины.
 */

import { admik, errJson, failJson, okJson } from '@/lib/admik'
import type { CdekPvz } from '@/lib/checkout'

export const dynamic = 'force-dynamic'

type AdmikPvz = {
  code?: unknown
  name?: unknown
  address?: unknown
  workTime?: unknown
  type?: unknown
  metro?: unknown
}

/** Непустая строка — обрезанная; иначе `null`. */
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** Тип пункта у админки (`PVZ | POSTAMAT`, docs/21 §3) → наш; незнакомый — не называем. */
const KINDS: Readonly<Record<string, CdekPvz['kind']>> = { PVZ: 'pvz', POSTAMAT: 'postamat' }

export async function GET(request: Request): Promise<Response> {
  const raw = new URL(request.url).searchParams.get('city_code') ?? ''
  const cityCode = Math.trunc(Number(raw))
  if (!raw || !Number.isFinite(cityCode) || cityCode <= 0) return errJson('bad-request', 400)

  // Покупатель сменил город — список пунктов прежнего уже не нужен.
  const res = await admik<AdmikPvz[]>(`/delivery/cdek/pvz?city_code=${cityCode}`, {
    signal: request.signal,
  })
  if (!res.ok) return failJson(res)

  const points: CdekPvz[] = (Array.isArray(res.data) ? res.data : [])
    .map((p) => ({
      code: typeof p.code === 'string' ? p.code : '',
      name: typeof p.name === 'string' ? p.name : '',
      address: typeof p.address === 'string' ? p.address : '',
      workTime: typeof p.workTime === 'string' ? p.workTime : null,
      kind: typeof p.type === 'string' && Object.hasOwn(KINDS, p.type) ? KINDS[p.type] : null,
      // Ближайшее метро по СДЭК (с 04.11.2026): в карточке пункта и в поиске.
      metro: text(p.metro),
    }))
    .filter((p) => p.code && p.address)
  return okJson(points)
}
