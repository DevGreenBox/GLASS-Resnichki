/**
 * Защита POST-ручки витрины, которую браузер зовёт со своих страниц (ревью
 * сдачи, Б-3 и Б-5) — сейчас это заявка «через менеджера» (`/api/manager-order`):
 *
 *   • только `application/json` (415): запрос с чужой страницы с `text/plain`
 *     уходит без preflight и раньше разбирался как JSON — заявка из браузера
 *     жертвы и её же потраченный лимит адреса; `application/json` с чужого
 *     сайта браузер без разрешения CORS не отправит;
 *   • не с чужого сайта (403): `Sec-Fetch-Site: cross-site`, а без него —
 *     `Origin` не совпал ни с `Host`, ни с `X-Forwarded-Host`, ни с адресом
 *     сайта (`siteOrigin`); поддомены магазина браузер помечает `same-site`;
 *   • тело не больше `POST_MAX_BYTES` (413): объявленное в `Content-Length` —
 *     до чтения, а без него (поток) `readJsonCapped` бросает чтение на пределе.
 *     Раньше `request.json()` читал в память сколько пришлёт.
 *
 * Без импортов: модуль читают и ручка, и `node --test`.
 */

/** Предел тела: заявка со 100 позициями и комментарием в 5000 знаков — около 25 КБ. */
export const POST_MAX_BYTES = 32 * 1024

type HeaderBag = { get(name: string): string | null }

/** Хост из адреса; не адрес — `null`. */
function hostOf(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    return new URL(url).host.toLowerCase()
  } catch {
    return null
  }
}

/**
 * Отказать ли запросу до чтения тела: `{ status }` — отказ (415, 403, 413),
 * `null` — читать дальше. `siteOrigin` — адрес сайта (`NEXT_PUBLIC_SITE_URL`):
 * за прокси `Host` бывает внутренним.
 */
export function postRefusal(headers: HeaderBag, siteOrigin?: string | null): { status: 403 | 413 | 415 } | null {
  const type = (headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  if (type !== 'application/json') return { status: 415 }

  const site = (headers.get('sec-fetch-site') ?? '').trim().toLowerCase()
  if (site === 'cross-site') return { status: 403 }
  const origin = headers.get('origin')
  if (origin !== null && site !== 'same-origin' && site !== 'same-site') {
    const from = hostOf(origin)
    const ours = [headers.get('host'), headers.get('x-forwarded-host')]
      .map((v) => v?.split(',')[0].trim().toLowerCase() || null)
      .concat(hostOf(siteOrigin))
      .filter((v): v is string => Boolean(v))
    if (!from || !ours.includes(from)) return { status: 403 }
  }

  const length = Number(headers.get('content-length'))
  if (Number.isFinite(length) && length > POST_MAX_BYTES) return { status: 413 }
  return null
}

/**
 * Тело — JSON-объект, прочитанный не дальше `max` байт: больше — 413 (чтение
 * брошено), не JSON или не объект — 400.
 */
export async function readJsonCapped(
  request: Request,
  max = POST_MAX_BYTES,
): Promise<{ ok: true; value: Record<string, unknown> } | { ok: false; status: 400 | 413 }> {
  const reader = request.body?.getReader()
  if (!reader) return { ok: false, status: 400 }
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel().catch(() => undefined)
      return { ok: false, status: 413 }
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const c of chunks) {
    bytes.set(c, at)
    at += c.byteLength
  }
  try {
    const v: unknown = JSON.parse(new TextDecoder().decode(bytes))
    return typeof v === 'object' && v !== null && !Array.isArray(v)
      ? { ok: true, value: v as Record<string, unknown> }
      : { ok: false, status: 400 }
  } catch {
    return { ok: false, status: 400 }
  }
}
