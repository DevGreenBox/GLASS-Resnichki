/**
 * Корзина и избранное в памяти вкладки — против хранилища браузера.
 *
 * `StoreProvider` читает хранилище при монтировании, а дальше только пишет в
 * него. Но память вкладки отстаёт от хранилища в двух случаях:
 *
 * - Страница разморожена из bfcache (Safari и iOS — всегда, Chrome — когда
 *   страница без `no-store`). Эффекты не перезапускаются, и корзина остаётся
 *   той, что была в миг ухода. Путь «корзина → оформление → банк → „Назад“ →
 *   заказ → ещё „Назад“» приводил в корзину с уже заказанной позицией, хотя
 *   заказ забрал её из хранилища: «+» записывал строку обратно, «Оформить
 *   заказ» создавал второй заказ (проверка 2б1, П-1).
 * - Хранилище поменяла другая вкладка: добавленное там здесь не появлялось,
 *   а следующая запись здесь затирала его (аудит A-15).
 */

import type { Currency } from './i18n'

/** Ключ корзины, избранного, валюты, страны и промокода в localStorage. */
export const STORE_KEY = 'glass.store.v1'

/** Повод перечитать: `pageshow` страницы или `storage` от другой вкладки. */
export type StoreSignal =
  | { type: 'pageshow'; persisted: boolean }
  /** `local` — событие от localStorage, а не от sessionStorage. `key: null` — хранилище очищено целиком. */
  | { type: 'storage'; key: string | null; local: boolean }

/**
 * Что перечитать из хранилища: его строку — или `null`, если нечего.
 *
 * `raw` — строка хранилища сейчас, `seen` — последняя строка, которую вкладка
 * сама прочитала или записала. Совпадают — память с хранилищем не расходится,
 * и перечитывание дало бы только лишнюю перерисовку. Это же рвёт петлю между
 * вкладками: прочитанное вкладка записывает обратно, и запись той же строки
 * события `storage` не порождает. Строка выйдет другой, только если чистка по
 * каталогу выбросила строки корзины, — тогда круг один, вторая чистка
 * выбрасывать уже нечего.
 *
 * Строки нет (хранилище очищено, запрещено, приватный режим) — память не
 * трогаем: без хранилища корзина живёт только в ней, и опустошать её нечем
 * оправдать.
 */
export function rereadStore(signal: StoreSignal, raw: string | null, seen: string | null): string | null {
  const due =
    signal.type === 'pageshow'
      ? signal.persisted
      : signal.local && (signal.key === STORE_KEY || signal.key === null)
  return due && raw !== null && raw !== seen ? raw : null
}

/* ─── Разбор строки хранилища ──────────────────────────────────────────── */

/**
 * Строка корзины, как её хранит `StoreProvider`. `name` — название товара на
 * языке страницы, где его положили (пачка 9а++): по нему корзина и оформление
 * называют строку, чью карточку админка сейчас не отдала; нет — slug.
 * `at` — когда её положили (мс, пачка 9а5): молодую строку чистка не трогает
 * (`young` в `parseStore`); нет — строка старше этого поля.
 */
export type StoredLine = { id: string; variant: string; qty: number; name?: string; at?: number }

/** Время добавления из хранилища: только положительное конечное число. */
function stamp(v: unknown): number | undefined {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

/** Длиннее названия в строке хранилища не держим: это подпись, а не текст. */
const NAME_MAX = 200

/**
 * Ключ строки — прежнего формата: артикул из файла витрины до каталога
 * админки (числовой артикул Gold Apple, «19000091588») или внутренний id
 * `glass-…`. Перевести его на slug можно только по артикулу варианта
 * прочитанного товара (`parseStore`): у несчитанного товара артикулов витрина
 * не знает — в списке админки их нет.
 *
 * По совпадению ключа с вариантом не судим (пачка 9а+++): у товара без
 * вариантов артикул по умолчанию — его slug (lib/admik-catalog,
 * `pickVariants`), и строка снятого товара без вариантов хранилась бы как
 * «прежнего формата».
 */
function oldKey(id: string): boolean {
  return /^\d+$/.test(id) || id.startsWith('glass-')
}

/**
 * Хранилище после разбора. `currency` и `country` — `null`, когда их нет или
 * они не из списков витрины: тогда `StoreProvider` берёт значения по умолчанию.
 */
export type StoredState = {
  cart: StoredLine[]
  favorites: string[]
  /** Когда отмечен товар избранного (мс, пачка 9а5) — только у оставшихся отметок. */
  favoritesAt: Record<string, number>
  currency: Currency | null
  country: string | null
  promo: string | null
  regionAsked: boolean
}

/** Товар каталога — ровно то, по чему сверяются строки корзины и избранного. */
type KnownProduct = { id: string; variants: readonly { sku: string }[] }

/**
 * Корзина после заказа: уходят только отправленные строки (товар и вариант),
 * остальные остаются. Раньше заказ опустошал корзину целиком — вместе со
 * строками, которых в заказе не было: их карточки не прочитались, и на
 * экране их не было (пачка 9а+, E-05).
 */
export function dropSent<L extends { id: string; variant: string }>(
  cart: readonly L[],
  sent: readonly { id: string; variant: string }[],
): L[] {
  return cart.filter((l) => !sent.some((s) => s.id === l.id && s.variant === l.variant))
}

/** Больше 99 штук одной позиции корзина не держит — как «+» и `add`. */
const QTY_MAX = 99

/**
 * Строка хранилища → корзина, избранное, валюта, страна, промокод, переспрос
 * региона. `null` — строка не JSON-объект: читать нечего, это первое посещение.
 *
 * Каждое поле разбирается само по себе, и испорченное поле не уносит соседние
 * (аудит E-13). Раньше одна строка корзины `null` роняла чтение целиком:
 * исключение глоталось, и следующая запись сохраняла пустые корзину,
 * избранное и рубли поверх всего, что лежало. А валюта не из списка (снятая с
 * витрины, пустая) давала `NaN` во всех ценах или `RangeError` при отрисовке.
 *
 * - Валюта — только из `currencies`, страна — только из `countries`.
 * - Строка корзины — только правильной формы: `id` и `variant` строками,
 *   количество целым больше нуля (строкой — тоже: «3» читается тройкой),
 *   больше 99 — 99. Остальные строки выбрасываются, годные остаются.
 * - Каталог прочитан (`known`) — строки и избранное сверяются с ним: снятое с
 *   продажи выбрасывается, старый ключ (артикул, внутренний id файла витрины)
 *   переводится на slug админки. Две строки, сошедшиеся на одном товаре и
 *   варианте, сливаются в одну: иначе в корзине две одинаковые строки с
 *   одним ключом. Каталога нет (админка не ответила) — сверять не с чем, и
 *   строки хранятся как есть. Товары из `keep` — их карточки не прочитаны
 *   (пачка 9а+): строки и избранное с этими slug-ами хранятся как есть, а не
 *   выбрасываются как снятые. Пока такие есть, хранится и строка прежнего
 *   формата (`oldKey`), которую не удалось перевести на прочитанный товар: она
 *   может быть строкой несчитанного, а перевести её на его slug нечем — в
 *   списке админки артикулов нет. Её покажут заглушкой с «Убрать»; когда
 *   каталог прочитается целиком, её переведут или выбросят, как раньше.
 * - Промокод разбирает `promo` (`storedPromo`): своих правил у этого файла нет.
 *
 * Импорты здесь только типовые: списки и разбор промокода приходят
 * параметрами — файл исполняет `node --test` без сборки.
 */
export function parseStore(
  raw: string,
  opts: {
    currencies: readonly string[]
    countries: readonly string[]
    known: readonly KnownProduct[] | null
    /** Slug-и товаров, чьи карточки не прочитаны: такие строки не сверяются. */
    keep?: readonly string[]
    /**
     * Строки и отметки моложе `ms` (по `at`, на момент `now`) не чистятся
     * (пачка 9а5, С-1): у каждого языка свой срок кэша списка, и список этого
     * языка мог ещё не узнать новинку, положенную со страницы другого.
     */
    young?: { now: number; ms: number }
    promo: (raw: unknown) => string | null
  },
): StoredState | null {
  let s: unknown
  try {
    s = JSON.parse(raw)
  } catch {
    return null
  }
  if (!s || typeof s !== 'object' || Array.isArray(s)) return null
  const o = s as Record<string, unknown>
  const { known } = opts
  const keep = opts.keep ?? []
  // Положили недавно — список этого языка мог ещё не узнать товар (С-1).
  // Время из будущего (часы браузера сдвинули назад, подложенное хранилище)
  // молодой строку не делает: иначе она держалась бы сколько угодно (9а6).
  const isYoung = (at: number | undefined) => {
    if (!opts.young || !at) return false
    const age = opts.young.now - at
    return age >= 0 && age < opts.young.ms
  }

  // Товар по ключу строки: slug админки или прежний ключ — артикул варианта.
  const find = (key: string) => known?.find((p) => p.id === key || p.variants.some((v) => v.sku === key))

  const cart: StoredLine[] = []
  for (const l of Array.isArray(o.cart) ? o.cart : []) {
    if (!l || typeof l !== 'object') continue
    const { id, variant } = l as Record<string, unknown>
    const n = Number((l as Record<string, unknown>).qty)
    if (typeof id !== 'string' || !id || typeof variant !== 'string' || !variant) continue
    if (!Number.isInteger(n) || n <= 0) continue
    const rawName = (l as Record<string, unknown>).name
    const name = typeof rawName === 'string' ? rawName.trim().slice(0, NAME_MAX) : ''
    const at = stamp((l as Record<string, unknown>).at)
    let line: StoredLine = { id, variant, qty: Math.min(QTY_MAX, n), ...(name ? { name } : {}), ...(at ? { at } : {}) }
    if (known && !keep.includes(id)) {
      const p = find(id) ?? known.find((x) => x.variants.some((v) => v.sku === variant))
      if (p && p.variants.some((v) => v.sku === variant)) line = { ...line, id: p.id }
      else if (!(keep.length && oldKey(id)) && !isYoung(at)) continue
    }
    const twin = cart.find((x) => x.id === line.id && x.variant === line.variant)
    if (twin) {
      twin.qty = Math.min(QTY_MAX, twin.qty + line.qty)
      if (line.at && (!twin.at || line.at > twin.at)) twin.at = line.at
    } else cart.push(line)
  }

  const rawAt = (o.favoritesAt && typeof o.favoritesAt === 'object' ? o.favoritesAt : {}) as Record<string, unknown>
  const favorites: string[] = []
  const favoritesAt: Record<string, number> = {}
  for (const id of Array.isArray(o.favorites) ? o.favorites : []) {
    if (typeof id !== 'string' || !id) continue
    const at = Object.hasOwn(rawAt, id) ? stamp(rawAt[id]) : undefined
    const key =
      known && !keep.includes(id)
        ? (find(id)?.id ?? ((keep.length && oldKey(id)) || isYoung(at) ? id : undefined))
        : id
    if (key && !favorites.includes(key)) {
      favorites.push(key)
      if (at) favoritesAt[key] = at
    }
  }

  const pick = (v: unknown, list: readonly string[]) =>
    typeof v === 'string' && list.includes(v) ? v : null

  return {
    cart,
    favorites,
    favoritesAt,
    currency: pick(o.currency, opts.currencies) as Currency | null,
    country: pick(o.country, opts.countries),
    promo: opts.promo(o.promo),
    regionAsked: o.regionAsked !== false,
  }
}
