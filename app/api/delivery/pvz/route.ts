/**
 * Пункты выдачи СДЭК: `GET /api/delivery/pvz?city_code=` → `/delivery/cdek/pvz`.
 *
 * Код города обязателен — это требование админки, и оно разумное: список ПВЗ
 * по всей стране бессмыслен и тяжёл. Поэтому пункт выдачи на витрине можно
 * выбрать только после города.
 *
 * Постаматы в ответ не попадают (`withoutPostamats`): админка оформляет
 * накладную на любой пункт тарифом 136 «склад-склад», а постамату нужен 368
 * «склад-постамат». Админка научится тарифу постамата — фильтр убрать.
 */

import { admik, errJson, failJson, okJson } from '@/lib/admik'
import type { CdekPvz } from '@/lib/checkout'
import { withoutPostamats } from '@/lib/checkout-delivery'

export const dynamic = 'force-dynamic'

type AdmikPvz = { code?: unknown; name?: unknown; address?: unknown; workTime?: unknown; type?: unknown }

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
    }))
    .filter((p) => p.code && p.address)
  // Тариф 136 ≠ постамат: заказ туда СДЭК, вероятно, не примет — не предлагаем.
  return okJson(withoutPostamats(points))
}
