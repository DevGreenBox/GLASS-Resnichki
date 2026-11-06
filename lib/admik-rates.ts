/**
 * Курсы валют витрины из админки (сквозная проверка сдачи, С-1).
 *
 * Было: цены в $, €, дирхамах и тенге считались по курсам, зашитым в код
 * (`RATES`, 1 $ = 92 ₽), а к оплате в валюте шёл курс админки (ЦБ или ручной
 * с вкладки «Курсы валют») — и «по курсу магазина» были подписаны два разных
 * числа. Теперь админка отдаёт в `GET /payments/options` поле `rates` — все
 * известные ей курсы, и при выключенных иностранных вариантах, — и витрина
 * считает по ним цены на карточке, в корзине и в шапке (lib/i18n, `ShopRates`).
 *
 * Читается, как реквизиты продавца (lib/admik-seller): перерисовка ISR — через
 * кэш данных со сроком каталога; запрос покупательницы — из памяти процесса,
 * копия любого возраста (не старше шести часов) годится. Админка старее (404),
 * модуль оплаты выключен или курса валюты нет — `NO_RATES` или неполный
 * набор: запасные курсы и подпись «ориентировочно».
 */

import { cache } from 'react'
import { admik, type AdmikResult } from './admik'
import { Lanes, ReadLog, asAnswer, catalogTtl, goneWindow, readOnRequest } from './catalog-snapshot'
import { NO_RATES, parseShopRates, type ShopRates } from './i18n'
import { processState } from './process-state'
import { liveRender } from './render-mode'

if (typeof window !== 'undefined') {
  throw new Error('lib/admik-rates: серверный модуль не должен попадать в браузер')
}

/** Срок кэша курсов — тот же, что у каталога: цены и курсы обновляются вместе. */
const TTL = catalogTtl(process.env.ADMIK_CATALOG_TTL)
const RETRY_TIMEOUT_MS = 4_000
const PATH = '/payments/options'

type Options = { rates?: unknown }

const reads = processState('rates.reads', () => new ReadLog())
const lanes = processState('admik.refresh-lanes', () => new Lanes())

/** Курсы на эту отрисовку: один запрос на все компоненты (`cache`). */
export const getShopRates = cache(async (): Promise<ShopRates> => {
  let res: AdmikResult<Options> | { ok: true; status: number; data: unknown } | { ok: false; status: number; code: 'upstream' }
  if (liveRender() !== true) {
    res = await admik<Options>(PATH, { revalidate: TTL, tags: ['rates'] })
  } else {
    const got = await readOnRequest(
      reads,
      PATH,
      (retry) => admik<Options>(PATH, retry === null ? {} : { timeoutMs: RETRY_TIMEOUT_MS }),
      { youngMs: TTL * 1000, goneMs: goneWindow(TTL), lanes },
    )
    res = asAnswer(got)
  }
  if (!res.ok || !res.data || typeof res.data !== 'object') return NO_RATES
  return parseShopRates((res.data as Options).rates)
})
