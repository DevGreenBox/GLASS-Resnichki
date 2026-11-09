/**
 * Своё ожидание поверх обещания (пачка 9а8 после ревью, Р-2).
 *
 * Next не передаёт наш `signal` в `fetch`, когда обновляет протухшую запись
 * кэша данных («don't pass through signal when revalidating», patch-fetch
 * Next 16.2 и 16.4): и в фоне на запросе, и на переднем плане в перерисовке ISR. Там
 * таймаут `AbortSignal.timeout` не действует, и запрос к зависшей админке
 * висит до `headersTimeout` undici — 300 с. Когда записи нет вовсе, Next держит
 * её замок до ответа, но замок у каждого запроса свой (`IncrementalCache`
 * создаётся на запрос): вместе с висящим ждут только чтения того же адреса в
 * той же отрисовке (повторное ревью 9а8). Первая отрисовка ISR-страницы, которой
 * нет в кэше (карточка новинки, заведённой после выкатки), при одной зависшей
 * карточке другого товара рисовалась больше минуты.
 *
 * `withDeadline` перестаёт ждать через `ms` и отклоняет обещание ошибкой
 * `TimeoutError` — той же, что `AbortSignal.timeout`, поэтому дальше сбой
 * разбирается как обычный таймаут (`timedOut`, lib/catalog-snapshot `missOf`).
 * Сам запрос доживает своё (сокет закроет undici), но отрисовку и ответ он
 * больше не держит; его поздняя ошибка поглощается здесь, а не роняет процесс.
 *
 * Импортов нет — модуль исполняет `node --test`.
 */
export function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  // Позднее отклонение брошенного обещания не должно стать «unhandled rejection».
  work.catch(() => {})
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const e = new Error('The operation was aborted due to timeout')
      e.name = 'TimeoutError'
      reject(e)
    }, ms)
  })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}
