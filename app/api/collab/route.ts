/**
 * Заявка со страницы «Сотрудничество».
 *
 * Заявки принимает Admik (раздел лидов), но витрина не ходит туда напрямую:
 * Admik пускает по разрешённому Origin, а серверный `fetch` его не ставит.
 * Поэтому `COLLAB_URL` указывает на внутренний вход Caddy на 127.0.0.1:3010 —
 * там Origin подставляется, и адрес Storefront API остаётся в одном месте,
 * рядом с остальной маршрутизацией. Та же схема у подписки (`SUBSCRIBE_URL`).
 *
 * Пока `COLLAB_URL` не задан, ручка честно отвечает 501, а форма показывает
 * это словами. Форма, которая молча глотает заявку, хуже отсутствующей.
 *
 * Отказ называется своим кодом (аудит E-09): `rate` — слишком много попыток
 * (429, наш лимит по IP или лимит ключа в админке), `upstream` — админка не
 * ответила за `FORM_TIMEOUT_MS` или ответила ошибкой. Раньше на всё это
 * форма писала «приём заявок ещё не подключён», а без таймаута запрос висел
 * минутами.
 */

import { errJson, overLimit } from '@/lib/admik'
import { refusalRetryAfter } from '@/lib/checkout-pay'
import { INSTAGRAM_HANDLE } from '@/lib/collab'

/** Сколько ждём админку: она на петле и отвечает за миллисекунды. */
const FORM_TIMEOUT_MS = 8000

export async function POST(request: Request) {
  // Лимит по IP: заявку человек отправляет один раз, а бот — тысячами.
  const over = overLimit(request, 'collab')
  if (over) return over

  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return Response.json({ error: 'bad-request' }, { status: 400 })
  }

  // Проверка на границе доверия, а не в браузере: шаблон в форме обходится.
  // Ведущие «@» снимаем сами — их дописывают по привычке, и отказывать
  // из-за лишнего знака незачем.
  const instagram = String(body.instagram ?? '')
    .trim()
    .replace(/^@+/, '')
  if (!INSTAGRAM_HANDLE.test(instagram)) {
    return Response.json({ error: 'bad-handle' }, { status: 400 })
  }

  // Длины обрезаны здесь, а не в Admik: иначе поле `message` на мегабайт
  // уходило бы по сети и ложилось в базу админки.
  const name = String(body.name ?? '')
    .trim()
    .slice(0, 120)
  const contact = String(body.contact ?? '')
    .trim()
    .slice(0, 200)
  const message = String(body.message ?? '')
    .trim()
    .slice(0, 2000)

  const endpoint = process.env.COLLAB_URL
  if (!endpoint) return Response.json({ error: 'not-configured' }, { status: 501 })

  // Админка пускает только по ключу; вход Caddy на :3010 передаёт его как есть.
  const key = process.env.ADMIK_API_KEY?.trim()
  let res: Response
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(key ? { 'X-Storefront-Key': key } : {}) },
      body: JSON.stringify({ instagram, name, contact, message }),
      signal: AbortSignal.timeout(FORM_TIMEOUT_MS),
    })
  } catch (e) {
    console.error('[collab] нет ответа', e instanceof Error ? e.message : e)
    return Response.json({ error: 'upstream' }, { status: 502 })
  }
  if (res.ok) return Response.json({ ok: true })
  if (res.status === 429) {
    return errJson('rate', 429, undefined, refusalRetryAfter(429, res.headers.get('retry-after')) ?? undefined)
  }
  console.error(`[collab] админка ответила ${res.status}`)
  return Response.json({ error: 'upstream' }, { status: 502 })
}
