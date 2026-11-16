/**
 * Продавец из админки Admik: телефон, почта, адрес и реквизиты ИП.
 *
 * Владелица правит их в админке («Настройки → Реквизиты и контакты»). До
 * 22.10.2026 правка на сайт не доезжала: витрина держала реквизиты константой
 * в lib/content.ts, и новая почта в админке соседствовала со старой на сайте.
 * Теперь источник — `GET /settings` Storefront API.
 *
 * КЭШ — как у каталога, но не дольше минуты (`settingsTtl`, пачка 16):
 * `revalidate` на 60 секунд, метка `settings`. Правка в админке доезжает до
 * витрины за минуту сама — так обещает подсказка админки, — а посетитель не
 * стоит админке ни одного запроса. Подвал с контактами есть на каждой
 * странице, поэтому и перерисовка ISR страниц — раз в минуту, а не в пять
 * (Revalidate 1m в журнале сборки); каталог при этом читается из своего кэша.
 * На запросе покупательницы (динамические корзина, оформление, «заказ
 * принят», «Мои заказы» — подвал есть везде) — тоже как у каталога (пачка
 * 9а8): память процесса, протухшее обновляется в фоне своим запросом с
 * таймаутом (lib/catalog-snapshot, `readLive`). Через кэш данных Next
 * зависшая ручка настроек держала бы каждый такой ответ до пяти минут: Next
 * обновляет протухшую запись без нашего таймаута и ждёт её перед концом ответа.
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
import { admik, type AdmikResult } from './admik'
import { Lanes, ReadLog, asAnswer, goneWindow, readOnRequest, settingsTtl } from './catalog-snapshot'
import { SELLER, type Seller } from './content'
import { socialLinks } from './seller-links'
import { processState } from './process-state'
import { liveRender } from './render-mode'

if (typeof window !== 'undefined') {
  throw new Error('lib/admik-seller: серверный модуль не должен попадать в браузер')
}

/** Сколько секунд витрина живёт на кэше реквизитов: как каталог, но не дольше минуты. */
const TTL = settingsTtl(process.env.ADMIK_CATALOG_TTL)

/** Ответ `GET /settings` — только то, что витрина показывает. */
type AdmikSettings = {
  contacts?: { phone?: unknown; email?: unknown; address?: unknown; socials?: unknown }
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

/**
 * Настройки в памяти процесса — для запросов покупательниц (пачка 9а8). Одна
 * на процесс, а не на копию модуля (lib/process-state).
 */
const reads = processState('settings.reads', () => new ReadLog())

/**
 * Места фоновых обновлений — одни на процесс для каталога, реквизитов и
 * соответствий slug → uuid (lib/catalog-snapshot, `Lanes`, пачка 9а8 после
 * ревью): не больше 8 обновлений к админке одновременно и ещё 2 места —
 * только первоочередным (список, реквизиты, лента; П-2 повторного ревью).
 */
const lanes = processState('admik.refresh-lanes', () => new Lanes())

/** Повтор после быстрого сбоя — с коротким ожиданием, как у каталога. */
const RETRY_TIMEOUT_MS = 4_000

/**
 * Один запрос настроек на отрисовку: продавец и порог доставки берут его оба.
 * Перерисовка ISR — через кэш данных; запрос покупательницы — из памяти
 * процесса (см. шапку). Копия любого возраста (не старше шести часов) годится:
 * судить по реквизитам не о чем, а без них подвал взял бы запасные `SELLER`.
 */
const getSettings = cache(async (): Promise<AdmikResult<AdmikSettings>> => {
  if (liveRender() !== true) return admik<AdmikSettings>('/settings', { revalidate: TTL, tags: ['settings'] })
  const got = await readOnRequest(
    reads,
    '/settings',
    (retry) => admik<AdmikSettings>('/settings', retry === null ? {} : { timeoutMs: RETRY_TIMEOUT_MS }),
    // Окно 404 и срок «без кэша» при 0 — те же правила, что у каталога (мелочи 4 и 7 ревью).
    // Первоочередное обновление (П-2): за висящими карточками не стоит.
    { youngMs: TTL * 1000, goneMs: goneWindow(TTL), lanes, first: true },
  )
  return asAnswer(got) as AdmikResult<AdmikSettings>
})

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
  const social = socialLinks(contacts.socials)
  return {
    phone: text(contacts.phone),
    email: text(contacts.email),
    address: text(contacts.address),
    legal: legalLine(legal),
    legalAddress: text(legal.legalAddress),
    // Instagram бренда стоит в подвале всегда (`SOCIAL`), поэтому и здесь: нет
    // его в «Соцсетях» админки (или там ссылка без ника) — тот же аккаунт.
    // Мессенджеры и ВКонтакте — только из админки.
    instagram: social.instagram ?? SELLER.instagram,
    whatsapp: social.whatsapp,
    telegram: social.telegram,
    vk: social.vk,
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
