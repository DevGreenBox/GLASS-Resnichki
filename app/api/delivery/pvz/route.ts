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
 *
 * Список города держим в памяти 20 минут — lib/ttl-cache: тридцать
 * покупателей из Москвы — это тридцать одинаковых списков на 500 пунктов, и
 * каждый шёл в админку под общим ключом и в СДЭК (аудит D-04). Отказ и
 * пустой список в кэш не попадают. Одновременные промахи по городу ждут один
 * запрос; промахи считает общий на все адреса бюджет пунктов (`overShared`,
 * 3-load.md, L4b) — сверх него 429, а не бюджет ключа, нужный расчёту.
 */

import { admik, errJson, failJson, okJson, overLimit, overShared, type AdmikResult } from '@/lib/admik'
import type { CdekPvz } from '@/lib/checkout'
import { PVZ_MAX, PVZ_TTL_MS, TtlCache, filledOk } from '@/lib/ttl-cache'
import { processState } from '@/lib/process-state'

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

// Один на процесс, а не на копию модуля (lib/process-state, пачка 9а7).
const POINTS = processState('delivery.pvz', () => new TtlCache<AdmikResult<CdekPvz[]>>(PVZ_TTL_MS, PVZ_MAX))

export async function GET(request: Request): Promise<Response> {
  // Лимит по IP — до кэша: и попадание в кэш стоит процессора.
  const over = overLimit(request, 'pvz')
  if (over) return over

  const raw = new URL(request.url).searchParams.get('city_code') ?? ''
  const cityCode = Math.trunc(Number(raw))
  if (!raw || !Number.isFinite(cityCode) || cityCode <= 0) return errJson('bad-request', 400)

  const res = await POINTS.load(
    String(cityCode),
    async (): Promise<AdmikResult<CdekPvz[]>> => {
      const shared = overShared('pvz')
      if (shared) return shared
      // Без `request.signal`: загрузку ждут все, кто спросил тот же город.
      const r = await admik<AdmikPvz[]>(`/delivery/cdek/pvz?city_code=${cityCode}`)
      return r.ok ? { ...r, data: toPoints(r.data) } : r
    },
    filledOk,
  )
  if (!res.ok) return failJson(res)
  return okJson(res.data)
}

function toPoints(data: AdmikPvz[] | null): CdekPvz[] {
  return (Array.isArray(data) ? data : [])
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
}
