/**
 * Подписка на письма.
 *
 * Сервиса рассылки у бренда пока нет, и форма, которая молча глотает адрес, —
 * хуже отсутствующей формы. Поэтому точка подстановки одна и явная:
 * переменная окружения SUBSCRIBE_URL. Пока её нет, ручка честно отвечает 501,
 * и форма показывает это словами.
 *
 * Когда сервис появится (Unisender, Sendsay, свой бэкенд), достаточно задать
 * SUBSCRIBE_URL — адрес уйдёт туда как { email } и ничего больше менять
 * не придётся.
 *
 * Отказ называется своим кодом (аудит E-09): `already` — адрес уже подписан
 * (409), `rate` — слишком много попыток (429, наш лимит по IP или лимит
 * ключа в админке), `upstream` — админка не ответила за `FORM_TIMEOUT_MS` или
 * ответила ошибкой. Раньше на всё это форма писала «рассылка ещё не
 * подключена», а без таймаута запрос висел минутами.
 */

import { errJson, overLimit } from '@/lib/admik'
import { refusalRetryAfter } from '@/lib/checkout-pay'

/** Сколько ждём админку: она на петле и отвечает за миллисекунды. */
const FORM_TIMEOUT_MS = 8000

export async function POST(request: Request) {
  // Лимит по IP: подписку человек отправляет один раз, а бот — тысячами.
  const over = overLimit(request, 'subscribe')
  if (over) return over

  let email = ''
  try {
    email = String(((await request.json()) as { email?: unknown }).email ?? '').trim()
  } catch {
    return Response.json({ error: 'bad-request' }, { status: 400 })
  }

  // Проверка на границе доверия, а не в браузере: type="email" обходится.
  if (!/^[^@\s]+@[^@\s.]+\.[^@\s]{2,}$/.test(email) || email.length > 254) {
    return Response.json({ error: 'bad-email' }, { status: 400 })
  }

  const endpoint = process.env.SUBSCRIBE_URL
  if (!endpoint) return Response.json({ error: 'not-configured' }, { status: 501 })

  // Админка пускает только по ключу; вход Caddy на :3010 передаёт его как есть.
  const key = process.env.ADMIK_API_KEY?.trim()
  let res: Response
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(key ? { 'X-Storefront-Key': key } : {}) },
      body: JSON.stringify({ email }),
      signal: AbortSignal.timeout(FORM_TIMEOUT_MS),
    })
  } catch (e) {
    console.error('[subscribe] нет ответа', e instanceof Error ? e.message : e)
    return Response.json({ error: 'upstream' }, { status: 502 })
  }
  if (res.ok) return Response.json({ ok: true })
  if (res.status === 409) return Response.json({ error: 'already' }, { status: 409 })
  if (res.status === 429) {
    return errJson('rate', 429, undefined, refusalRetryAfter(429, res.headers.get('retry-after')) ?? undefined)
  }
  // Адрес мы проверили сами; не принял его и разбор админки — это всё ещё «адрес».
  if (res.status === 400 || res.status === 422) return Response.json({ error: 'bad-email' }, { status: 400 })
  console.error(`[subscribe] админка ответила ${res.status}`)
  return Response.json({ error: 'upstream' }, { status: 502 })
}
