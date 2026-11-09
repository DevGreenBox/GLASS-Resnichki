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

/*
  Ключ заказа (`Idempotency-Key`) рядом с черновиком (финальный обход, С-1). Обновила
  страницу, пока идёт «Отправляем…»: ключ был только в памяти, и повторное нажатие
  создавало второй заказ, два письма и два резерва. Теперь он лежит здесь с составом
  корзины: тот же состав — тот же ключ, и админка вернёт уже созданный заказ. Состав
  другой — ключа нет: под старым пришёл бы старый заказ. Заказ подтверждён или заявка
  менеджеру принята — стирается. `prints` — отпечатки прежних попыток для `repeatNote`,
  в них контакты, поэтому живут и стираются вместе с черновиком.
*/
const ORDER_KEY = 'glass.checkout.key'

export type OrderKey = { key: string; bind: string; prints: string[] }

export function orderKeyBind(items: readonly { slug: string; sku: string; qty: number }[]): string {
  return JSON.stringify(items.map((i) => [i.slug, i.sku, i.qty]))
}

export function readOrderKey(store: DraftStore | null, bind: string): OrderKey | null {
  try {
    const raw: unknown = JSON.parse(store?.getItem(ORDER_KEY) ?? 'null')
    if (typeof raw !== 'object' || raw === null) return null
    const { key, bind: saved, prints } = raw as Record<string, unknown>
    if (typeof key !== 'string' || !key || saved !== bind) return null
    return { key, bind, prints: Array.isArray(prints) ? prints.filter((p) => typeof p === 'string') : [] }
  } catch {
    return null
  }
}

export function writeOrderKey(store: DraftStore | null, value: OrderKey): void {
  try {
    store?.setItem(ORDER_KEY, JSON.stringify(value))
  } catch {
    /* Хранилище запрещено или переполнено: ключ остаётся в памяти, как раньше. */
  }
}

export function clearOrderKey(store: DraftStore | null): void {
  try {
    store?.removeItem(ORDER_KEY)
  } catch {
    /* Некуда и незачем сообщать. */
  }
}
