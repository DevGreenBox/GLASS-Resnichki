/**
 * Позиции корзины → позиции админки: slug и артикул → uuid варианта или товара
 * (lib/admik, `resolveItems`). Правила без сети — их исполняет `node --test`.
 *
 * СООТВЕТСТВИЕ ИЗ КОПИИ (пачка 9а8 после ревью, Р-1). Соответствие slug → uuid
 * живёт в памяти процесса (`readLive`): моложе 10 минут — свежее, старше —
 * отдаётся сразу копией (`stale`) и обновляется в фоне. По копии о составе не
 * судят (правило 9а5): вариант могли добавить или пересоздать, а slug — отдать
 * другому товару. Поэтому:
 *   • расчёт по копии разворачивает позицию, если она в копии есть; нет её в
 *     копии (артикула нет, вариантов несколько) — ждёт свежее соответствие не
 *     дольше `REF_WAIT_MS` и разворачивает заново; не дождался — «магазин не
 *     ответил, повторите» (`upstream`, 502), а не «снято с продажи» (422);
 *   • заказ разворачивает только по свежему соответствию (`fresh`): старое —
 *     ждёт обновления с тем же потолком, не дождался — `upstream`. Заказ
 *     дороже лишних ста миллисекунд, а копия могла бы отправить его на uuid
 *     прежнего товара.
 * «Снято» (`unavailable`) — только по свежему соответствию или по 404.
 *
 * Импортов нет — модуль исполняет `node --test`.
 */

/** Сколько расчёт и заказ ждут свежее соответствие вместо копии. */
export const REF_WAIT_MS = 4_000

export type ProductRef = { productId: string; variants: { id: string; sku: string }[] }

/** Позиция в том виде, в каком её принимает админка (цены нет — anti-tamper). */
export type AdmikLine = { productId?: string; variantId?: string; qty: number }

/**
 * Соответствие или почему его нет. `stale` — из копии старше срока: развернуть
 * по нему можно, решить «снято» — нет.
 */
export type RefGot = { ok: true; ref: ProductRef; stale?: true } | { ok: false; code: string; retryAfter?: number }

/** Карточка админки (`GET /products/:slug`) → соответствие; без id — товара для заказа нет. */
export function toRef(data: unknown): RefGot {
  const d = data as { id?: unknown; variants?: unknown } | null | undefined
  if (!d || typeof d.id !== 'string') return { ok: false, code: 'unavailable' }
  const variants = Array.isArray(d.variants) ? (d.variants as { id?: unknown; sku?: unknown }[]) : []
  return {
    ok: true,
    ref: {
      productId: d.id,
      variants: variants
        .filter((v): v is { id: string; sku: unknown } => typeof v?.id === 'string')
        .map((v) => ({ id: v.id, sku: typeof v.sku === 'string' ? v.sku : '' })),
    },
  }
}

type Miss = { kind: string; retryAfter?: number }
type Ans = { ok: boolean; code?: string; data?: unknown; retryAfter?: number }

/**
 * Что вернуло чтение соответствия (`readLive` или, для `fresh`, `readFresh`
 * из lib/catalog-snapshot) → соответствие или код отказа.
 *
 * - `young` и ответ админки — свежее соответствие;
 * - `good` — копия: при `fresh` (ждали свежее и не получили — обновление не
 *   удалось) это `upstream`, иначе соответствие с `stale`; копия без id — тоже
 *   не повод говорить «снято»: `upstream`;
 * - 404 — «снято» (`unavailable`), другой отказ админки — его код;
 * - сбой без запроса (отрицательный кэш, не дождались): лимит — `rate` со
 *   сроком, отказ ключа — `not-configured`, остальное — `upstream`.
 */
export function refOf(
  got:
    | { kind: 'young'; data: unknown }
    | { kind: 'good'; data: unknown }
    | { kind: 'fresh'; res: Ans }
    | { kind: 'miss'; res: Ans | null; miss: Miss },
  fresh = false,
): RefGot {
  if (got.kind === 'young') return toRef(got.data)
  if (got.kind === 'good') {
    if (fresh) return { ok: false, code: 'upstream' }
    const ref = toRef(got.data)
    return ref.ok ? { ...ref, stale: true } : { ok: false, code: 'upstream' }
  }
  const res = got.res
  if (res?.ok) return toRef(res.data)
  if (res) {
    return {
      ok: false,
      code: res.code === 'not-found' ? 'unavailable' : (res.code ?? 'upstream'),
      ...(res.retryAfter ? { retryAfter: res.retryAfter } : {}),
    }
  }
  if (got.kind !== 'miss') return { ok: false, code: 'upstream' }
  if (got.miss.kind === 'rate') return { ok: false, code: 'rate', ...(got.miss.retryAfter ? { retryAfter: got.miss.retryAfter } : {}) }
  return { ok: false, code: got.miss.kind === 'refused' ? 'not-configured' : 'upstream' }
}

/**
 * Позиция по соответствию — или `null`, если её в нём нет.
 *
 * Вариант ищем по артикулу. Если артикул не совпал, но вариант в админке один
 * и у нас он тоже один (`localVariants`) — это тот же товар под другим именем
 * артикула, и брать его можно. Вариантов у товара в админке нет — позиция по
 * id товара. Во всех остальных случаях позиции нет: продать покупателю не то,
 * что он выбрал, хуже, чем сказать, что позиции нет.
 */
export function lineFor(ref: ProductRef, item: { sku: string; qty: number }, localVariants: number): AdmikLine | null {
  const bySku = ref.variants.find((v) => v.sku && v.sku === item.sku)
  if (bySku) return { variantId: bySku.id, qty: item.qty }
  if (ref.variants.length === 1 && localVariants <= 1) return { variantId: ref.variants[0].id, qty: item.qty }
  if (ref.variants.length === 0) return { productId: ref.productId, qty: item.qty }
  return null
}

export type Resolved =
  | {
      ok: true
      lines: AdmikLine[]
      /** Slug-и, развёрнутые по копии соответствия (`stale`): расчёт по ним — не повод говорить «снято». */
      stale: string[]
    }
  | { ok: false; code: string; slugs: string[]; retryAfter?: number }

/**
 * Разворачивает позиции витрины в позиции админки (см. шапку).
 *
 * `ref(slug, fresh)` — соответствие: `fresh: false` — из памяти, копия
 * допустима (`stale`); `fresh: true` — только свежее (ждёт не дольше
 * `REF_WAIT_MS`). `localVariants(slug)` — сколько вариантов у товара в каталоге
 * витрины. `opts.fresh` — заказ: только свежие соответствия.
 *
 * Недоступность конкретных позиций называем по именам, остальное — общей бедой
 * связи: перечислять slug-и при упавшей админке значит врать.
 */
export async function resolveWith(
  items: readonly { slug: string; sku: string; qty: number }[],
  localVariants: (slug: string) => number,
  ref: (slug: string, fresh: boolean) => Promise<RefGot>,
  opts: { fresh?: boolean } = {},
): Promise<Resolved> {
  const resolved = await Promise.all(
    items.map(async (item) => {
      const local = localVariants(item.slug)
      let got = await ref(item.slug, opts.fresh === true)
      // По копии позиция не разворачивается — копия могла не знать новый вариант: ждём свежее.
      if (got.ok && got.stale && !lineFor(got.ref, item, local)) got = await ref(item.slug, true)
      if (!got.ok) return { slug: item.slug, line: null, code: got.code, retryAfter: got.retryAfter, stale: false }
      const line = lineFor(got.ref, item, local)
      if (!line) return { slug: item.slug, line: null, code: got.stale ? 'upstream' : 'unavailable', stale: false }
      return { slug: item.slug, line, code: null, stale: got.stale === true }
    }),
  )

  const broken = resolved.find((r) => r.code && r.code !== 'unavailable')
  if (broken?.code) {
    // Срок у `rate` (429) — дальше, в `Retry-After` ответа ручки (lib/admik, `resolveFail`).
    return { ok: false, code: broken.code, slugs: [], ...('retryAfter' in broken && broken.retryAfter ? { retryAfter: broken.retryAfter } : {}) }
  }
  const bad = resolved.filter((r) => r.line === null).map((r) => r.slug)
  if (bad.length) return { ok: false, code: 'unavailable', slugs: bad }
  return {
    ok: true,
    lines: resolved.map((r) => r.line as AdmikLine),
    stale: [...new Set(resolved.filter((r) => r.stale).map((r) => r.slug))],
  }
}
