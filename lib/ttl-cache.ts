/**
 * Короткий кэш в памяти процесса — для справочников СДЭК, которые витрина
 * спрашивает у админки: подсказки городов и пункты выдачи (аудит D-04).
 *
 * Справочники СДЭК меняются раз в сутки, а читаются на каждом шаге каждого
 * покупателя. Тридцать покупателей из Москвы, выбирающих пункт, — это
 * тридцать одинаковых списков на 500 пунктов: каждый идёт в СДЭК, тратит
 * общий ключ витрины и разбирается дважды на двух ядрах. С кэшем — один.
 *
 * Кэшируется только удачный ответ (`keep`): отказ админки, таймаут и 429
 * повторяются при следующем запросе — сбой не должен закрепляться на минуты.
 * Пустой список пунктов выдачи — тоже; пустые подсказки живут минуту
 * (`hintsKeep`). Размер ограничен (`max`): при переборе запросов ботом
 * вытесняются самые старые записи.
 *
 * Одновременные промахи по одному ключу ждут один запрос (`load`): полсотни
 * покупателей, набравших один новый город, — одно обращение к админке, а не
 * полсотни (3-load.md, L-04).
 *
 * Здесь же — `RefreshCache` для списка способов оплаты: своя память со сроком,
 * одно обновление на ключ и прежнее значение при сбое.
 *
 * Импортов нет: файл исполняет `node --test` без сборки.
 */

/**
 * Подсказки городов по (страна, запрос) — 10 минут. Записи мелкие (до 12
 * городов), запросов разных много: предел 2000 записей — около 2–4 МБ.
 */
export const CITY_HINTS_TTL_MS = 10 * 60_000
export const CITY_HINTS_MAX = 2000

/**
 * Пустые подсказки — минута. «Такого города нет» для (страна, запрос) — это
 * нормальный ответ СДЭК, а не сбой; без кэша каждая повторная буква того же
 * запроса и каждый бот с перебором шли в админку под общим ключом (L4b).
 * Минута, а не десять: если пусто оттого, что СДЭК ответил не то, — недолго.
 */
export const CITY_HINTS_EMPTY_TTL_MS = 60_000

/**
 * Пункты выдачи по коду города — 20 минут. Москва — около 500 пунктов, это
 * сотня-другая килобайт; городов-миллионников мало, у остальных списки
 * короткие. 300 городов — с запасом.
 */
export const PVZ_TTL_MS = 20 * 60_000
export const PVZ_MAX = 300

/** Запрос подсказок для админки: без пробелов по краям и без повторных внутри. */
export function hintsQuery(q: string): string {
  return q.trim().replace(/\s+/g, ' ')
}

/**
 * Ключ подсказок: страна поиска и запрос без учёта регистра и лишних
 * пробелов. Поиск СДЭК от регистра не зависит, поэтому «москва», «Москва» и
 * « МОСКВА » — одна запись, а не три обращения к админке.
 */
export function hintsKey(country: string, q: string): string {
  return `${country}|${hintsQuery(q).toLowerCase()}`
}

/**
 * Что кэшировать из пунктов выдачи: удачный ответ с непустым списком. Пустой
 * — тоже ответ, но тот же пустой список админка отдаёт, когда СДЭК вернул не
 * то, что ждали; закрепить его на 20 минут значило бы спрятать пункты выдачи
 * целого города. Пустые ответы дёшевы — пусть идут заново. У подсказок пустой
 * ответ живёт минуту — `hintsKeep`.
 */
export function filledOk(r: { ok: boolean; data?: unknown }): boolean {
  return r.ok && Array.isArray(r.data) && r.data.length > 0
}

/**
 * Что кэшировать из подсказок: непустой ответ — на срок кэша (10 минут),
 * пустой удачный — на минуту (`CITY_HINTS_EMPTY_TTL_MS`), отказ — никак.
 */
export function hintsKeep(r: { ok: boolean; data?: unknown }): boolean | number {
  if (filledOk(r)) return true
  return r.ok && Array.isArray(r.data) ? CITY_HINTS_EMPTY_TTL_MS : false
}

/**
 * Решение `keep` о загруженном значении: `true` — на срок кэша, число — на
 * столько миллисекунд, `false` или `0` — не кэшировать.
 */
export type Keep<V> = (value: V) => boolean | number

/** Вызов загрузчика: исключение, брошенное сразу, — тоже отказ обещания. */
function start<V>(fetch: () => Promise<V>): Promise<V> {
  try {
    return Promise.resolve(fetch())
  } catch (e) {
    return Promise.reject(e)
  }
}

export class TtlCache<V> {
  private readonly entries = new Map<string, { until: number; value: V }>()
  /** Загрузки в пути: ключ → обещание ответа. Запись живёт, пока ответ не пришёл. */
  private readonly pending = new Map<string, Promise<V>>()
  // Поля — явно, без свойств-параметров конструктора: `node --test` снимает
  // только типы и такой синтаксис не исполняет.
  private readonly ttlMs: number
  private readonly max: number
  private readonly now: () => number

  constructor(ttlMs: number, max: number, now: () => number = Date.now) {
    this.ttlMs = ttlMs
    this.max = max
    this.now = now
  }

  get size(): number {
    return this.entries.size
  }

  get(key: string): V | undefined {
    const hit = this.entries.get(key)
    if (!hit) return undefined
    if (hit.until <= this.now()) {
      this.entries.delete(key)
      return undefined
    }
    return hit.value
  }

  set(key: string, value: V, ttlMs: number = this.ttlMs): void {
    // Свежая запись — в конец: в начале таблицы остаются самые старые.
    this.entries.delete(key)
    if (this.entries.size >= this.max) this.evict()
    this.entries.set(key, { until: this.now() + ttlMs, value })
  }

  /**
   * Значение из кэша — или загрузка. В кэш попадает только то, что одобрил
   * `keep` (на срок кэша или на свой); остальное возвращается как есть и в
   * следующий раз грузится заново.
   *
   * Один полёт на ключ: пока загрузка идёт, остальные промахи по тому же
   * ключу ждут её ответа, а не шлют свой запрос. Ответ — и удачный, и отказ —
   * получают все ждавшие; отказ при этом в кэш не попадает, и следующий
   * промах после него — новый запрос. 🔴 Поэтому загрузка общая и не должна
   * зависеть от того, кто пришёл первым: сигнал отмены запроса покупателя ей
   * не передают — иначе ушедший первым уронил бы ответ всем остальным.
   */
  load(key: string, fetch: () => Promise<V>, keep: Keep<V>): Promise<V> {
    const hit = this.get(key)
    if (hit !== undefined) return Promise.resolve(hit)
    const flying = this.pending.get(key)
    if (flying) return flying
    const p = start(fetch)
      .then((value) => {
        const k = keep(value)
        if (k === true) this.set(key, value)
        else if (typeof k === 'number' && k > 0) this.set(key, value, k)
        return value
      })
      .finally(() => this.pending.delete(key))
    this.pending.set(key, p)
    return p
  }

  /** Сначала просроченные, потом — самые старые, пока не освободится десятая часть. */
  private evict(): void {
    const t = this.now()
    const target = this.max - Math.max(1, Math.floor(this.max / 10))
    for (const [key, e] of this.entries) {
      if (e.until <= t) this.entries.delete(key)
    }
    for (const key of this.entries.keys()) {
      if (this.entries.size <= target) break
      this.entries.delete(key)
    }
  }
}

/**
 * Память со сроком для значения, которое нужно почти каждому просмотру
 * страницы и которое лучше показать прежним, чем никаким, — список способов
 * оплаты (lib/admik-payments, 3-load.md, L-03).
 *
 * Зачем своя, а не кэш `fetch` Next: тот, когда запись протухла, отдаёт её и
 * запускает фоновое обновление на КАЖДЫЙ запрос, заставший её протухшей.
 * Пятьдесят просмотров оформления сразу после срока — триста запросов в
 * админку (6 списков × 50), почти все одновременно.
 *
 * Здесь:
 *   • в срок (`ttlMs`) — значение из памяти, без запроса;
 *   • срок вышел — одно обновление на ключ, остальные ждут его же;
 *   • обновление не удалось (`fetch` вернул `undefined` или бросил) —
 *     прежнее значение (stale-if-error), предупреждение в журнал (`warn`), и
 *     следующая попытка — не раньше чем через `retryMs`: лежащую или занятую
 *     админку не спрашиваем на каждом просмотре;
 *   • прежнего нет (холодный старт) — `undefined`, в память ничего не
 *     кладётся: следующий просмотр спросит снова.
 *
 * Сколько ждать загрузчик, решает он сам (свой таймаут): память его не
 * обрывает.
 */
export class RefreshCache<V> {
  private readonly entries = new Map<string, { until: number; at: number; value: V }>()
  private readonly pending = new Map<string, Promise<V | undefined>>()
  // Поля — явно: `node --test` не исполняет свойства-параметры конструктора.
  private readonly ttlMs: number
  private readonly retryMs: number
  private readonly now: () => number
  private readonly warn: (key: string, ageMs: number) => void

  constructor(
    ttlMs: number,
    retryMs: number,
    now: () => number = Date.now,
    warn: (key: string, ageMs: number) => void = () => {},
  ) {
    this.ttlMs = ttlMs
    this.retryMs = retryMs
    this.now = now
    this.warn = warn
  }

  load(key: string, fetch: () => Promise<V | undefined>): Promise<V | undefined> {
    const hit = this.entries.get(key)
    if (hit && hit.until > this.now()) return Promise.resolve(hit.value)
    const flying = this.pending.get(key)
    if (flying) return flying
    const p = start(fetch)
      .catch(() => undefined)
      .then((value) => {
        const t = this.now()
        if (value !== undefined) {
          this.entries.set(key, { until: t + this.ttlMs, at: t, value })
          return value
        }
        const prev = this.entries.get(key)
        if (!prev) return undefined
        this.warn(key, t - prev.at)
        prev.until = t + this.retryMs
        return prev.value
      })
      .finally(() => this.pending.delete(key))
    this.pending.set(key, p)
    return p
  }
}
