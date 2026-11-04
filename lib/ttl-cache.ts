/**
 * Короткий кэш в памяти процесса — для справочников СДЭК, которые витрина
 * спрашивает у админки: подсказки городов и пункты выдачи (аудит D-04).
 *
 * Справочники СДЭК меняются раз в сутки, а читаются на каждом шаге каждого
 * покупателя. Тридцать покупателей из Москвы, выбирающих пункт, — это
 * тридцать одинаковых списков на 500 пунктов: каждый идёт в СДЭК, тратит
 * общий ключ витрины и разбирается дважды на двух ядрах. С кэшем — один.
 *
 * Кэшируется только удачный ответ (`keep`): отказ админки, таймаут, 429 и
 * пустой список повторяются при следующем запросе — сбой не должен
 * закрепляться на минуты. Размер ограничен (`max`): при переборе запросов
 * ботом вытесняются самые старые записи.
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
 * Пункты выдачи по коду города — 20 минут. Москва — около 500 пунктов, это
 * сотня-другая килобайт; городов-миллионников мало, у остальных списки
 * короткие. 300 городов — с запасом.
 */
export const PVZ_TTL_MS = 20 * 60_000
export const PVZ_MAX = 300

/** Ключ подсказок: страна поиска и запрос как есть (регистр не трогаем — ищет СДЭК). */
export function hintsKey(country: string, q: string): string {
  return `${country}|${q}`
}

/**
 * Что кэшировать: удачный ответ с непустым списком. Пустой — тоже ответ
 * («такого города нет»), но тот же пустой список админка отдаёт, когда СДЭК
 * вернул не то, что ждали; закрепить его на 20 минут значило бы спрятать
 * пункты выдачи целого города. Пустые ответы дёшевы — пусть идут заново.
 */
export function filledOk(r: { ok: boolean; data?: unknown }): boolean {
  return r.ok && Array.isArray(r.data) && r.data.length > 0
}

export class TtlCache<V> {
  private readonly entries = new Map<string, { until: number; value: V }>()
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

  set(key: string, value: V): void {
    // Свежая запись — в конец: в начале таблицы остаются самые старые.
    this.entries.delete(key)
    if (this.entries.size >= this.max) this.evict()
    this.entries.set(key, { until: this.now() + this.ttlMs, value })
  }

  /**
   * Значение из кэша — или загрузка. В кэш попадает только то, что одобрил
   * `keep`; остальное возвращается как есть и в следующий раз грузится заново.
   */
  async load(key: string, fetch: () => Promise<V>, keep: (value: V) => boolean): Promise<V> {
    const hit = this.get(key)
    if (hit !== undefined) return hit
    const value = await fetch()
    if (keep(value)) this.set(key, value)
    return value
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
