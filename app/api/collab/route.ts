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
 */

import { INSTAGRAM_HANDLE } from '@/lib/collab'

export async function POST(request: Request) {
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
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(key ? { 'X-Storefront-Key': key } : {}) },
    body: JSON.stringify({ instagram, name, contact, message }),
  })
  return Response.json({ ok: res.ok }, { status: res.ok ? 200 : 502 })
}
