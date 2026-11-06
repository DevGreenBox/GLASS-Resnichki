/**
 * Чей это рендер: перерисовка ISR (или сборка) — или запрос покупательницы
 * (пачка 9а8, Б-1, С-2).
 *
 * От этого зависит, можно ли каталогу и реквизитам ходить в кэш данных Next.
 * В перерисовке ISR протухшую запись Next перечитывает сам и ждёт свежую — это
 * фон, покупательница получает прежнюю копию страницы. На запросе (динамические
 * корзина, оформление, «заказ принят», «Мои заказы», ручки) Next отдаёт
 * протухшую запись сразу, а обновляет её без нашего таймаута и держит ответ,
 * пока обновление не кончится (lib/catalog-snapshot, `readLive`). Макет
 * `[lang]` один на те и другие страницы и сам не знает, под какой отрисован.
 *
 * Различает их та же развилка, что и в Next (`patch-fetch`, Next 16.2):
 * `workStore.isStaticGeneration` — правда в пререндере страниц (сборка и
 * перерисовка ISR), ложь на запросе. Ложь и там, где ответ не кэшируется
 * (`supportsDynamicResponse`): в `generateStaticParams` на сборке, в серверных
 * действиях и черновиках — для них это безвредно, а `generateStaticParams`
 * читает каталог через кэш данных явно (`getCatalog(…, 'params')`, ревью 9а8,
 * мелочь 6). Публичного API для этого нет (сверено с документацией Next 16),
 * поэтому хранилище берём у самого подменённого Next `fetch` — он отдаёт его
 * внешним потребителям (`__nextGetStaticStore`), и это ровно то хранилище, по
 * которому `fetch` решает, обновлять запись в фоне или ждать.
 *
 * Не видно (другой Next без этого хука, вызов вне рендера) — `null`, и
 * вызывающий читает по-старому, через кэш данных: «запрос» вместо «ISR»
 * сделал бы ISR-страницы динамическими (запрос мимо кэша в перерисовке —
 * «static to dynamic» в журнале и без обновления копии), а обратная ошибка —
 * всего лишь поведение до пачки 9а8.
 *
 * Импортов нет — модуль исполняет `node --test`.
 */

type WorkStore = { isStaticGeneration?: unknown }
type StaticStoreHook = { __nextGetStaticStore?: () => { getStore?: () => WorkStore | undefined } | undefined }

/** `true` — запрос покупательницы, `false` — сборка или перерисовка ISR, `null` — не видно. */
export function liveRender(fetchFn: unknown = globalThis.fetch): boolean | null {
  const hook = (fetchFn as StaticStoreHook | undefined)?.__nextGetStaticStore
  if (typeof hook !== 'function') return null
  const store = hook()?.getStore?.()
  if (!store || typeof store.isStaticGeneration !== 'boolean') return null
  return !store.isStaticGeneration
}
