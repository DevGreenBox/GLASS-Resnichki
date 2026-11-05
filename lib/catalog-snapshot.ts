/**
 * Полнота снимка каталога (аудит E-05, пачка 9а+): правила без сети и без
 * React — их исполняет `node --test`, а берут `lib/admik-catalog` (сервер),
 * ручки расчёта и заказа (`lib/checkout-items`) и `StoreProvider` (браузер).
 *
 * «Не прочитали» и «не продаётся» — разные беды. Карточка, которую админка не
 * отдала (таймаут, перезапуск, 502, лимит ключа), — дыра в нашем знании, а не
 * снятый товар. Раньше снимок с такой дырой выходил с `ok: true`, и корзина с
 * избранным у каждой, кто открыл страницу в это окно, теряли эту позицию
 * навсегда.
 *
 * Дыра считается поштучно (`unread` — slug-и несчитанных карточек), а не одним
 * признаком на весь снимок: одна постоянно падающая карточка не должна
 * выключать чистку корзин от действительно снятых товаров, 404 их карточек и
 * «снято с продажи» в заказе — у всех и навсегда.
 */

/* ─── Почему не прочитали ─────────────────────────────────────────────── */

/**
 * Карточка или страница списка не прочитана — и почему; `null` — прочитана
 * (или ответ по существу: 404, товара нет).
 *
 * - `upstream` — сбой связи без таймаута или 5xx админки, а также 200 без
 *   нужного тела: быстрый сбой, второй запрос сразу может пройти.
 * - `timeout` — админка не ответила за время ожидания: висит. Второй запрос
 *   повис бы так же и удвоил бы ожидание страницы.
 * - `rate` — лимит ключа витрины (429): второй запрос в этом окне —
 *   гарантированный второй 429, и он сжигает то же ведро чтения, из которого
 *   живут расчёт корзины, подсказки, пункты выдачи и статус заказа.
 * - `refused` — отказ по существу запроса: 401/403 (ключ разъехался, модуль
 *   выключен), 400. Повтор ничего не изменит.
 *
 * 404 — товара в админке нет: его сняли или удалили, а список ещё помнит
 * (список и карточки живут в кэше каждый своим сроком). Это ответ, а не дыра.
 * `valid` — годится ли тело ответа 200: у карточки — не пусто, у страницы
 * списка — массив. Ответ 200 не того тела — `upstream` с `badBody`: Next
 * кладёт в кэш любой 200, и такой ответ живёт там полный срок (`retryNow`).
 */
export type Miss = { kind: 'upstream' | 'timeout' | 'rate' | 'refused'; retryAfter?: number; badBody?: true }

export function missOf(
  res: { ok: boolean; code?: string; data?: unknown; timedOut?: boolean; retryAfter?: number },
  valid: (data: unknown) => boolean = (d) => d !== null && d !== undefined,
): Miss | null {
  if (res.ok) return valid(res.data) ? null : { kind: 'upstream', badBody: true }
  switch (res.code) {
    case 'not-found':
      return null
    case 'upstream':
      return { kind: res.timedOut ? 'timeout' : 'upstream' }
    case 'rate':
      return { kind: 'rate', ...(res.retryAfter ? { retryAfter: res.retryAfter } : {}) }
    default:
      return { kind: 'refused' }
  }
}

/**
 * Повторять сразу — только быстрый сбой связи, и только пока он не затянулся.
 * Ответ 200 не того тела (`badBody`) — коротким сроком кэша (пачка 9а++): Next
 * кладёт в кэш любой 200, повтор с тем же ключом и тем же сроком получил бы
 * тот же мусор на пять минут, а с коротким Next сочтёт его протухшим уже через
 * 15 с (срок протухания — по `revalidate` вызова) и перечитает. У затянувшейся
 * карточки — нет и его (пачка 9а+++): повтор с коротким сроком опускает срок
 * ISR всех страниц до 15 с, и одна давно сломанная карточка держала бы так
 * весь сайт. У списка (`list`) — всегда: без него каталога нет вовсе.
 */
export function retryNow(miss: Miss, persistent: boolean, list = false): boolean {
  if (miss.badBody) return list || !persistent
  return miss.kind === 'upstream' && !persistent
}

/**
 * Сбой одного и того же адреса подряд — с какого момента (в памяти процесса).
 * Затянувшийся (`PERSIST_MS`) сбой — уже не «моргнула админка», а поломка
 * одной карточки: её больше не повторяют сразу и по ней не укорачивают срок
 * страниц (`pageTtl`) — иначе одна сломанная карточка навсегда держала бы
 * страницы на перерисовке раз в 15 с.
 */
export const PERSIST_MS = 10 * 60_000

/**
 * Отрицательный кэш (пачка 9а+++): адрес, упавший меньше `NEGATIVE_MS` назад,
 * не перечитывается — отдаётся тот же сбой сразу, без запроса. Неудачный ответ
 * Next в кэш данных не кладёт, и без этого одна сломанная карточка при
 * большом трафике (корзина и оформление — динамические, каждый заход читает
 * каталог) стоила бы тысячи запросов в минуту из ведра чтения ключа, а
 * зависшая — по 12 с ожидания на каждый заход. Лимит ключа (429) — не раньше
 * его `Retry-After`.
 */
export const NEGATIVE_MS = 15_000

type MissEntry = { first: number; last: number; miss: Miss }

export class MissLog {
  private log = new Map<string, MissEntry>()
  /** Сбой адреса `key` в `now`; затянулся ли он (с первого сбоя подряд). */
  note(key: string, now: number, miss: Miss): boolean {
    const first = this.log.get(key)?.first ?? now
    this.log.set(key, { first, last: now, miss })
    return now - first >= PERSIST_MS
  }
  /** Сбой затянулся, если он сейчас повторится. */
  persistent(key: string, now: number): boolean {
    const first = this.log.get(key)?.first
    return first !== undefined && now - first >= PERSIST_MS
  }
  /**
   * Свежий сбой этого адреса (`NEGATIVE_MS`, у лимита — `Retry-After`) — тот
   * же сбой, без запроса; иначе `null` — спрашивать.
   */
  recent(key: string, now: number): (Miss & { persistent: boolean }) | null {
    const e = this.log.get(key)
    if (!e) return null
    const window = e.miss.kind === 'rate' ? Math.max(NEGATIVE_MS, (e.miss.retryAfter ?? 0) * 1000) : NEGATIVE_MS
    return now - e.last < window ? { ...e.miss, persistent: now - e.first >= PERSIST_MS } : null
  }
  /** Адрес прочитан — счёт сбоев с нуля. */
  clear(key: string): void {
    this.log.delete(key)
  }
}

/**
 * Срок ISR страницы, на которой видна дыра в каталоге, в секундах; `null` —
 * срок не трогать (как у каталога, `ttl`).
 *
 * - быстрый сбой (`upstream`) — 15 с (`short`): следующая перерисовка, скорее
 *   всего, прочитает;
 * - админка висит (`timeout`) — минута: перерисовка раз в 15 с ждала бы те же
 *   12 с и держала бы потоки;
 * - лимит ключа (`rate`) — не короче минуты и не короче `Retry-After`: раньше
 *   все страницы уходили на 15 с ровно тогда, когда ведро чтения пусто;
 * - отказ по существу (`refused`) и затянувшийся сбой — срок не трогаем: ни
 *   ключ, ни сломанная карточка от частой перерисовки не починятся.
 *
 * Сбоев несколько — берётся самый длинный срок (не мельче самой осторожной
 * причины), но не длиннее срока каталога.
 */
export function pageTtl(
  misses: readonly (Miss & { persistent?: boolean })[],
  limits: { short: number; ttl: number },
): number | null {
  let out: number | null = null
  for (const m of misses) {
    if (m.persistent) continue
    const sec =
      m.kind === 'upstream' ? limits.short : m.kind === 'timeout' ? 60 : m.kind === 'rate' ? Math.max(60, m.retryAfter ?? 0) : null
    if (sec !== null) out = Math.max(out ?? 0, sec)
  }
  return out === null ? null : Math.min(out, limits.ttl)
}

/**
 * Срок страницы при сбое списка товаров (пачка 9а++). «Затянулся» здесь не
 * отменяет короткий срок, как у карточки: сломанная карточка — одна позиция,
 * а без списка «каталог недоступен» на всей главной, в каталоге и корзине, и
 * после долгого падения админки он держался бы ещё полный срок кэша. Список —
 * один запрос на перерисовку, раз в минуту это дёшево; затянувшийся сбой — не
 * чаще минуты.
 */
export function listPageTtl(
  miss: Miss & { persistent?: boolean },
  limits: { short: number; ttl: number },
): number | null {
  const ttl = pageTtl([{ ...miss, persistent: false }], limits)
  return ttl !== null && miss.persistent ? Math.max(ttl, Math.min(60, limits.ttl)) : ttl
}

/** Два срока страницы → один: самый длинный из названных (осторожнее), `null` — ни одного. */
export function longerTtl(a: number | null, b: number | null): number | null {
  return a === null ? b : b === null ? a : Math.max(a, b)
}

/* ─── Снимок ──────────────────────────────────────────────────────────── */

export type SnapshotState = {
  /** Знаем ли мы состав каталога хоть как-то: список прочитан и в нём что-то нашлось. */
  ok: boolean
  /**
   * Несчитанные карточки (slug-и) — или `null`, если список сам не прочитан
   * целиком: не ответил, ответил не списком, обрезан потолком витрины или пуст.
   * Тогда судить о составе каталога нечем вовсе. Пустой список — тоже `null`:
   * «в магазине ни одного товара» скорее сбой админки, чем правда, и корзины по
   * нему не чистятся.
   */
  unread: string[] | null
  /** Список прочитан целиком и все карточки прочитаны (`unread` пуст). */
  complete: boolean
}

/**
 * `listOk` — список прочитан до конца и каждая страница — массив; `truncated` —
 * товаров больше, чем витрина держит (`CATALOG_MAX`), и хвост мы не видели;
 * `listed` — сколько slug-ов в списке; `products` — сколько из них стали
 * товарами витрины; `unread` — slug-и несчитанных карточек.
 *
 * `ok` — как и раньше: список прочитан, но ни одной карточки — для витрины
 * это та же беда связи, что и неотвеченный список.
 */
export function snapshotState(args: {
  listOk: boolean
  truncated: boolean
  listed: number
  products: number
  unread: readonly string[]
}): SnapshotState {
  const ok = args.listOk && (args.products > 0 || args.listed === 0)
  const known = args.listOk && !args.truncated && args.listed > 0
  const unread = known ? [...args.unread] : null
  return { ok, unread, complete: unread !== null && unread.length === 0 }
}

/**
 * Что известно о товаре по снимку: `read` — он в каталоге; `unread` — его
 * карточку не прочитали или не прочитан сам список: судить нельзя; `gone` —
 * список прочитан, карточки прочитаны, а товара нет — снят.
 *
 * Только `gone` даёт право на 404 карточки, «снято с продажи» в заказе и
 * чистку корзины.
 */
export function slugFate(
  snapshot: { products: readonly { slug: string }[]; unread: readonly string[] | null },
  slug: string,
): 'read' | 'unread' | 'gone' {
  if (snapshot.products.some((p) => p.slug === slug)) return 'read'
  if (snapshot.unread === null || snapshot.unread.includes(slug)) return 'unread'
  return 'gone'
}

/**
 * С чем сверять хранилище при чтении: товары и slug-и, которые надо сохранить
 * как есть (несчитанные). `null` — сверять не с чем: список не прочитан, и
 * строки корзины и избранного хранятся как есть.
 */
export function purgeAgainst<T>(catalog: {
  products: T[]
  unread: readonly string[] | null
}): { products: T[]; keep: readonly string[] } | null {
  return catalog.unread === null ? null : { products: catalog.products, keep: catalog.unread }
}

/**
 * Строки корзины против каталога на экране — для корзины и оформления.
 *
 * `cart` — сколько строк в корзине, `shown` — скольким нашёлся товар.
 * По полному снимку чистка уже выбросила строки без товара, и сказать нечего.
 * По неполному: ни одной нечего показать — `lost` («каталог недоступен», а не
 * «корзина пуста», аудит A-19); части — `unread` («часть товаров не
 * загрузилась, они сохранены»: оформление ждёт, пока загрузятся).
 */
export function cartGap(cart: number, shown: number, complete: boolean): 'lost' | 'unread' | null {
  if (complete || shown >= cart) return null
  return shown === 0 ? 'lost' : 'unread'
}
