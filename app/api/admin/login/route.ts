/**
 * Вход в админку блога.
 *
 * Пароль приходит один раз, дальше работает подписанный cookie. Ответ на
 * неверный пароль не уточняет, что именно не так, и не отличается по времени
 * от верного: сравнение идёт через `timingSafeEqual` в `lib/admin-auth`.
 */

import { ADMIN_COOKIE, checkPassword, cookieOptions, issueToken } from '@/lib/admin-auth'
import { cookies } from 'next/headers'

export async function POST(request: Request) {
  let body: { password?: unknown }
  try {
    body = (await request.json()) as { password?: unknown }
  } catch {
    return Response.json({ error: 'bad-request' }, { status: 400 })
  }

  if (!checkPassword(String(body.password ?? ''))) {
    return Response.json({ error: 'bad-password' }, { status: 401 })
  }

  ;(await cookies()).set(ADMIN_COOKIE, issueToken(), cookieOptions())
  return Response.json({ ok: true })
}
