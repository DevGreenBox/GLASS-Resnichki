/**
 * Вход в админку блога.
 *
 * Пользователей здесь ровно один — клиент, — поэтому ни базы, ни таблицы
 * сессий нет: пароль лежит в переменной окружения, а сессия умещается в один
 * подписанный cookie. База ради одного пароля — это ещё одна вещь, которую
 * надо бэкапить и переносить при переезде сервера.
 *
 * Cookie устроен как `<время выдачи>.<HMAC этого времени>`. Подпись не даёт
 * подделать значение, а само время задаёт срок: ключ `ADMIN_SECRET` остаётся
 * на сервере, и без него собрать валидный cookie нельзя. Хранить в нём что-то
 * ещё не нужно — отвечать на вопрос «кто это» не требуется.
 *
 * Секретов в коде нет. Без `ADMIN_SECRET` вход закрыт вообще: иначе HMAC
 * считался бы на пустом ключе, и cookie подписал бы любой.
 */

import { createHmac, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'

export const ADMIN_COOKIE = 'glass_admin'

/** Срок жизни сессии — неделя. */
const MAX_AGE_SEC = 7 * 24 * 60 * 60

function sign(payload: string): string {
  return createHmac('sha256', process.env.ADMIN_SECRET || '').update(payload).digest('hex')
}

/**
 * Сравнение за постоянное время.
 *
 * Обычное `===` на строках выходит из цикла на первом несовпавшем знаке, и по
 * времени ответа пароль подбирается знак за знаком. `timingSafeEqual` требует
 * равной длины, поэтому длину проверяем отдельно — она и так видна по размеру
 * запроса, секрета в ней нет.
 */
function sameBytes(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

export function checkPassword(given: string): boolean {
  const expected = process.env.ADMIN_PASSWORD || ''
  // Пустой пароль в окружении не должен открывать вход пустой строкой.
  return !!expected && !!process.env.ADMIN_SECRET && sameBytes(given, expected)
}

export function issueToken(): string {
  const issued = Date.now().toString()
  return `${issued}.${sign(issued)}`
}

function isValidToken(token: string | undefined): boolean {
  if (!token || !process.env.ADMIN_SECRET) return false
  // Разделитель ищем с конца: подпись — шестнадцатеричная и точек не содержит,
  // а вот в полезной части они однажды появиться могут.
  const cut = token.lastIndexOf('.')
  if (cut < 0) return false
  const payload = token.slice(0, cut)
  if (!sameBytes(token.slice(cut + 1), sign(payload))) return false
  const issued = Number(payload)
  return Number.isFinite(issued) && Date.now() - issued < MAX_AGE_SEC * 1000
}

/** Проверка сессии. Вызывается и страницей админки, и каждой её ручкой. */
export async function isAuthed(): Promise<boolean> {
  const jar = await cookies()
  return isValidToken(jar.get(ADMIN_COOKIE)?.value)
}

/**
 * `httpOnly` — чтобы cookie не достался скрипту на странице, `sameSite: lax` —
 * чтобы чужая форма не отправила запрос в админку от имени клиента.
 *
 * `secure` под переменной, а не константой: на боевом домене он нужен, а в
 * разработке по `http://localhost` cookie с ним браузер просто не примет, и
 * войти в админку локально стало бы нельзя.
 */
export function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: MAX_AGE_SEC,
    secure: process.env.ADMIN_COOKIE_SECURE === '1',
  }
}
