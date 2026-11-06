/**
 * Заявка «заказ через менеджера»: `POST /api/manager-order` → `POST /leads`
 * админки с `kind: "manager_order"` (docs/21 §6, пачка 10б админки).
 *
 * Для стран, где на сайте нет онлайн-оплаты и доставки СДЭК (ОАЭ, Европа,
 * Турция, UZ/AZ/TJ, «Другая страна»): заявка с составом корзины видна в
 * «Заявках» админки со страной, магазину уходит письмо «Новая заявка на заказ
 * из страны …». Заказ и резерв не создаются, цену называет менеджер. Раньше
 * был только `mailto:` — в админке ничего (Т8, №5). Форму и тексты держит
 * lib/manager-order; подключает их оформление.
 *
 * Лимит по IP — первой строкой (5 за 10 минут, как у «Сотрудничества»): лимит
 * записи админки общий на ключ витрины, и поток заявок с одного адреса выжег
 * бы его заказам всех покупательниц. Форма проверяется здесь теми же
 * правилами, что у админки (`parseManagerOrder`): в админку не уходит ни
 * мегабайт комментария, ни чужой код страны.
 *
 * Ревью сдачи (Б-2, Б-3, Б-5): сверх лимита по IP — общий потолок заявок со
 * всех адресов (`leads`, 20 в минуту, lib/rate-limit): бюджет записи ключа в
 * админке общий с заказами и оплатой, и заявки не должны его выбирать; он
 * считается после разбора — мусор потолок не тратит. Только JSON со своего
 * сайта и не больше 32 КБ (lib/post-guard): 415, 403, 413.
 *
 * Ответ: `{ ok: true }` — принято; `{ error: 'invalid', field }` 400 — поле
 * не прошло проверку; 422 админки — `invalid` без поля (её текст по-русски, а
 * форма говорит на трёх языках; текст — в журнал); 429 — `rate` с
 * `retryAfter`; 501 — не подключено; 502 — админка не ответила.
 */

import { admik, errJson, overLimit, overShared } from '@/lib/admik'
import { parseManagerOrder } from '@/lib/manager-order'
import { postRefusal, readJsonCapped } from '@/lib/post-guard'

export const dynamic = 'force-dynamic'

/** Сколько ждём админку: она на петле и отвечает за миллисекунды. */
const TIMEOUT_MS = 8000

export async function POST(request: Request): Promise<Response> {
  const over = overLimit(request, 'manager')
  if (over) return over

  const refused = postRefusal(request.headers, process.env.NEXT_PUBLIC_SITE_URL)
  if (refused) return errJson('bad-request', refused.status)
  const body = await readJsonCapped(request)
  if (!body.ok) return errJson('bad-request', body.status)
  const parsed = parseManagerOrder(body.value)
  if (!parsed.ok) return Response.json({ error: 'invalid', field: parsed.field }, { status: 400 })

  // Общий потолок со всех адресов — последним перед админкой.
  const shared = overShared('leads')
  if (shared && !shared.ok) return errJson('rate', 429, undefined, shared.retryAfter)

  const res = await admik<{ id?: unknown }>('/leads', { method: 'POST', body: parsed.body, timeoutMs: TIMEOUT_MS })
  if (res.ok) return Response.json({ ok: true })
  if (res.code === 'rate') return errJson('rate', 429, undefined, res.retryAfter)
  if (res.code === 'not-configured') return errJson('not-configured', 501)
  // Не дождались (8 с): заявка могла записаться — 504, и форма скажет «не знаем,
  // дошла ли», а не «попробуйте ещё раз» (М-6: иначе вторая такая же заявка).
  if (res.timedOut) return errJson('upstream', 504)
  if (res.status === 422 || res.status === 400) {
    console.error(`[manager-order] админка не приняла заявку: ${res.status} ${res.detail?.message ?? '—'}`)
    return errJson('invalid', 422)
  }
  return errJson('upstream', 502)
}
