/**
 * Заказ с ручки витрины для страницы статуса (`/orders/<номер>`).
 *
 * Без ключа запрос не уходит (пачка 16): админка без ключа всегда отвечает
 * «не найдено» — и на настоящий номер, и на выдуманный (иначе по разнице
 * ответов перебирались бы номера заказов), — а ответ 404 браузер печатал в
 * консоль покупательницы (замечание тестировщика 15.11). Ответ тот же, что
 * дала бы админка, только без запроса; слова «откройте по ссылке из письма»
 * выбирает страница.
 *
 * Отмену (`AbortError`) пробрасывает — её молча гасит вызывающий.
 */

import { isApiError, type ApiErrorCode, type OrderState } from './checkout.ts'
import { rateWait } from './checkout-pay.ts'

/** `wait` — для `rate` (429): через сколько секунд повторить. */
export type Loaded = { ok: true; order: OrderState } | { ok: false; code: ApiErrorCode; wait?: number }

export async function loadOrder(number: string, token: string | null, signal: AbortSignal): Promise<Loaded> {
  if (!token) return { ok: false, code: 'not-found' }
  const res = await fetch(`/api/orders/${encodeURIComponent(number)}`, {
    headers: { 'x-order-token': token },
    signal,
  })
  const payload: unknown = await res.json().catch(() => null)
  if (res.ok) return { ok: true, order: (payload as { data: OrderState }).data }
  const code = isApiError(payload) ? payload.error : 'upstream'
  return { ok: false, code, ...(code === 'rate' ? { wait: rateWait(payload) } : {}) }
}
