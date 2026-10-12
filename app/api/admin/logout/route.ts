/**
 * Выход из админки.
 *
 * POST, а не GET: по GET браузер сходил бы сам — с предзагрузки ссылки или с
 * картинки на чужой странице, — и клиента выбрасывало бы из админки без его
 * участия.
 */

import { ADMIN_COOKIE } from '@/lib/admin-auth'
import { cookies } from 'next/headers'

export async function POST() {
  ;(await cookies()).delete(ADMIN_COOKIE)
  return Response.json({ ok: true })
}
