/**
 * Журнал при сбоях — первая строка в окне и счётчик (пачка 9а8, М-1).
 *
 * Простой админки на 30 с давал сотни строк «[admik] … нет ответа», а
 * несчитанная карточка — до тысячи строк «[admik-catalog] … не прочитаны» за
 * минуту: одинаковые, по строке на каждое чтение. В таком журнале не видно ни
 * начала сбоя, ни соседних бед. Теперь строка одного вида пишется раз в окно
 * (`windowMs`), а промолчанные считаются и называются первой строкой
 * следующего окна — так же, как первый отказ окна у лимита по IP
 * (lib/admik, `overLimit`).
 *
 * Вид строки — ключ (`pass`): его выбирает вызывающий так, чтобы разные беды
 * не прятали друг друга. Ключей не больше `max`: самые старые забываются.
 *
 * Импортов нет — модуль исполняет `node --test`.
 */
export class LogGate {
  private seen = new Map<string, { from: number; skipped: number }>()
  readonly windowMs: number
  private readonly max: number

  constructor(windowMs = 60_000, max = 1_000) {
    this.windowMs = windowMs
    this.max = max
  }

  /**
   * Писать ли строку вида `key` сейчас: `{ skipped }` — писать (и столько таких
   * промолчали с прошлой записанной), `null` — промолчать.
   */
  pass(key: string, now = Date.now()): { skipped: number } | null {
    const e = this.seen.get(key)
    if (e && now - e.from >= 0 && now - e.from < this.windowMs) {
      e.skipped += 1
      return null
    }
    this.seen.delete(key)
    this.seen.set(key, { from: now, skipped: 0 })
    if (this.seen.size > this.max) this.seen.delete(this.seen.keys().next().value as string)
    return { skipped: e?.skipped ?? 0 }
  }
}

/** Хвост строки журнала: « (+N таких за прошлые W с)» — или пусто, если промолчанных не было. */
export function skippedNote(gate: { skipped: number }, windowMs: number): string {
  return gate.skipped > 0 ? ` (+${gate.skipped} таких за прошлые ${Math.round(windowMs / 1000)} с)` : ''
}
