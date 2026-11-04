/**
 * Ключи к оформленным заказам — в браузере покупателя.
 *
 * Админка отдаёт `accessToken` один раз, при создании заказа, и больше его
 * никому не показывает: по нему открывается статус заказа без регистрации.
 * Кабинета у витрины нет (гостевое оформление), поэтому хранить токен может
 * только сам браузер — рядом с корзиной и избранным, в localStorage.
 *
 * Это не замена ссылке из письма: письмо приходит с номером и токеном в
 * адресе и работает с любого устройства. Хранилище закрывает другой случай —
 * вернуться к заказу с того же устройства, ничего не вводя.
 */

const KEY = 'glass.orders.v1'
/** Больше десяти последних заказов в браузере держать незачем. */
const LIMIT = 10

/**
 * Запасная память на время жизни вкладки — когда хранилище браузера
 * запрещено (строгие настройки cookie, часть встроенных браузеров) или
 * переполнено. Без неё ключ из ссылки письма терялся сразу: страница убирает
 * его из адреса, перечитывает заказ уже без него и пишет «оформлен в другом
 * браузере», а кнопка «Оплатить» без ключа не работала вовсе (аудит B-13).
 * Переходы внутри сайта вкладку не перезагружают, поэтому ключ доживает и до
 * «заказ принят» после оформления.
 */
const memory = new Map<string, string>()

export type SavedOrder = { number: string; token: string; at: number }

function read(): SavedOrder[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const list: unknown = JSON.parse(raw)
    if (!Array.isArray(list)) return []
    return list.filter(
      (o): o is SavedOrder =>
        typeof o?.number === 'string' && typeof o?.token === 'string' && Boolean(o.number),
    )
  } catch {
    // Приватный режим, повреждённое или недоступное хранилище.
    return []
  }
}

export function saveOrder(number: string, token: string): void {
  if (!number || !token) return
  memory.set(number, token)
  try {
    const next = [{ number, token, at: Date.now() }, ...read().filter((o) => o.number !== number)]
    localStorage.setItem(KEY, JSON.stringify(next.slice(0, LIMIT)))
  } catch {
    /* не сохранилось — до закрытия вкладки ключ держит `memory`, дальше — ссылка из письма */
  }
}

export function orderToken(number: string): string | null {
  return memory.get(number) ?? read().find((o) => o.number === number)?.token ?? null
}

export function lastOrder(): SavedOrder | null {
  return read()[0] ?? null
}
