/**
 * Продавец из админки Admik: телефон, почта, адрес и реквизиты ИП.
 *
 * Владелица правит их в админке («Настройки → Реквизиты и контакты»). До
 * 22.10.2026 правка на сайт не доезжала: витрина держала реквизиты константой
 * в lib/content.ts, и новая почта в админке соседствовала со старой на сайте.
 * Теперь источник — `GET /settings` Storefront API.
 *
 * КЭШ — как у каталога: `revalidate` на `ADMIK_CATALOG_TTL` секунд (по
 * умолчанию 5 минут), метка `settings`. Правка в админке доезжает до витрины
 * за это время сама, а посетитель не стоит админке ни одного запроса.
 *
 * ПУСТОЕ ПОЛЕ — ПУСТОЕ. Админка ответила, а почты в ней нет — витрина строку
 * прячет, а не достаёт старую из `SELLER`: иначе стёртое в админке жило бы на
 * сайте дальше, и это тот же дефект с другой стороны. `SELLER` идёт в дело,
 * только когда админка не ответила вовсе: последние известные реквизиты лучше
 * страницы, на которой не сказано, кто продаёт.
 *
 * Банковские реквизиты админка витрине не отдаёт (DTO настроек их режет), а
 * отсюда в страницы уходят только пять строк ниже.
 *
 * Тот же ответ несёт порог бесплатной доставки (`getFreeDelivery`): его
 * владелица задаёт в «Настройках → Каталог и заказы», и по нему же админка
 * обнуляет доставку в расчёте корзины.
 */

import { cache } from 'react'
import { admik } from './admik'
import { SELLER, type Seller } from './content'

if (typeof window !== 'undefined') {
  throw new Error('lib/admik-seller: серверный модуль не должен попадать в браузер')
}

/** Сколько секунд витрина живёт на кэше реквизитов — столько же, сколько каталог. */
const TTL = (() => {
  const raw = Number(process.env.ADMIK_CATALOG_TTL)
  return Number.isFinite(raw) && raw >= 0 ? Math.trunc(raw) : 300
})()

/** Ответ `GET /settings` — только то, что витрина показывает. */
type AdmikSettings = {
  contacts?: { phone?: unknown; email?: unknown; address?: unknown }
  legalEntity?: {
    name?: unknown
    inn?: unknown
    kpp?: unknown
    ogrn?: unknown
    legalAddress?: unknown
  }
  /** Порог в копейках; 0 — выключен (docs/21 §6 админки). */
  delivery?: { freeDeliveryThreshold?: unknown }
}

/** Один запрос настроек на отрисовку: продавец и порог доставки берут его оба. */
const getSettings = cache(() => admik<AdmikSettings>('/settings', { revalidate: TTL, tags: ['settings'] }))

const text = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim() : null

/** «ИП Лелари Светлана Витальевна, ОГРНИП …, ИНН …» — строка оферты. */
function legalLine(e: NonNullable<AdmikSettings['legalEntity']>): string | null {
  const name = text(e.name)
  if (!name) return null
  const ogrn = text(e.ogrn)
  const inn = text(e.inn)
  const kpp = text(e.kpp)
  return [
    // В админке форма записана полностью; в строке оферты принято «ИП».
    name.replace(/^индивидуальный предприниматель\s+/iu, 'ИП '),
    // 15 цифр — ОГРНИП предпринимателя, 13 — ОГРН организации.
    ogrn ? `${ogrn.length === 15 ? 'ОГРНИП' : 'ОГРН'} ${ogrn}` : null,
    inn ? `ИНН ${inn}` : null,
    kpp ? `КПП ${kpp}` : null,
  ]
    .filter(Boolean)
    .join(', ')
}

/**
 * Продавец для страниц. `cache` из React: подвал и страница контактов зовут
 * его в одном запросе, а в админку уходит одно обращение.
 */
export const getSeller = cache(async (): Promise<Seller> => {
  const res = await getSettings()
  if (!res.ok || !res.data) return SELLER

  const contacts = res.data.contacts ?? {}
  const legal = res.data.legalEntity ?? {}
  return {
    phone: text(contacts.phone),
    email: text(contacts.email),
    address: text(contacts.address),
    legal: legalLine(legal),
    legalAddress: text(legal.legalAddress),
  }
})

/**
 * Порог бесплатной доставки в рублях — для текста «Доставка и оплата» в
 * карточке товара и на странице доставки.
 *
 * `null` — порога нет: выключен в админке (0) или админка не ответила. Тогда
 * фразы о пороге на сайте нет вовсе. Запасного числа, как у реквизитов, здесь
 * нет намеренно: устаревший порог обещал бы бесплатную доставку, которой
 * расчёт корзины не даст.
 */
export const getFreeDelivery = cache(async (): Promise<number | null> => {
  const res = await getSettings()
  const kopecks = Number(res.ok ? res.data?.delivery?.freeDeliveryThreshold : undefined)
  return Number.isFinite(kopecks) && kopecks > 0 ? Math.round(kopecks) / 100 : null
})
