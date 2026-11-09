/**
 * Черновик формы оформления (ревью, мелочь 5).
 *
 * Отказ «нет в наличии» отправляет в корзину убрать позицию, а поля оформления
 * живут в `useState`: возвращаясь, покупательница находила форму пустой и
 * набирала всё заново. Теперь набранное лежит в `sessionStorage`: только эта
 * вкладка и только пока она открыта, на сервер не уходит. Заказ оформлен или
 * заявка менеджеру принята — черновик стирается (ревью, С-1). «Не знаем, дошла
 * ли заявка» — не стирается: набранное может пригодиться для повтора.
 *
 * Модуль без React и окружения: хранилище передаётся параметром. Оно бывает
 * запрещено настройками браузера, поэтому чтение и запись не бросают: форма
 * работает и без черновика.
 */

import type { Place } from './checkout-delivery.ts'

const KEY = 'glass.checkout.draft'
/** Поле не длиннее этого: хранилище читают при каждом открытии оформления. */
const MAX = 2000

type Draftable = 'courier' | 'pvz'

export type CheckoutDraft = {
  name: string
  email: string
  phone: string
  address: string
  comment: string
  method: Draftable
  /** Город и пункт выдачи. `null` — в хранилище нет годных; форма начнёт с пустого. */
  place: Place | null
}

/** Что умеет браузерное хранилище из того, что нужно черновику. */
export type DraftStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const line = (v: unknown): string => (typeof v === 'string' ? v.slice(0, MAX) : '')

function placeOf(v: unknown): Place | null {
  const p = (v ?? {}) as Partial<Place>
  const city = (p.city ?? {}) as Partial<Place['city']>
  if (typeof p.country !== 'string' || typeof p.input !== 'string' || typeof p.pvzCode !== 'string') return null
  if (typeof city.name !== 'string' || !(city.code === null || typeof city.code === 'number')) return null
  return { country: p.country, input: line(p.input), city: { name: line(city.name), code: city.code }, pvzCode: line(p.pvzCode) }
}

export function readDraft(store: DraftStore | null): CheckoutDraft | null {
  try {
    const raw: unknown = JSON.parse(store?.getItem(KEY) ?? 'null')
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
    const d = raw as Record<string, unknown>
    if (typeof d.name !== 'string') return null
    return {
      name: line(d.name),
      email: line(d.email),
      phone: line(d.phone),
      address: line(d.address),
      comment: line(d.comment),
      method: d.method === 'pvz' ? 'pvz' : 'courier',
      place: placeOf(d.place),
    }
  } catch {
    return null
  }
}

/** Пустую форму не храним: одна выбранная страна — ещё не черновик. */
export function writeDraft(store: DraftStore | null, draft: CheckoutDraft): void {
  try {
    const { name, email, phone, address, comment, place } = draft
    const empty = !name && !email && !phone && !address && !comment && !place?.input && !place?.pvzCode
    if (empty) store?.removeItem(KEY)
    else store?.setItem(KEY, JSON.stringify(draft))
  } catch {
    /* Хранилище запрещено или переполнено: без черновика форма работает так же. */
  }
}

export function clearDraft(store: DraftStore | null): void {
  try {
    store?.removeItem(KEY)
  } catch {
    /* Некуда и незачем сообщать: черновик и так недоступен. */
  }
}
