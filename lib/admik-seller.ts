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
}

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
  const res = await admik<AdmikSettings>('/settings', { revalidate: TTL, tags: ['settings'] })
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
