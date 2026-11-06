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

type WorkStore = { isStaticGeneration?: unknown; page?: unknown }
type StaticStoreHook = { __nextGetStaticStore?: () => { getStore?: () => WorkStore | undefined } | undefined }

/** Хранилище работы Next, которое отдаёт подменённый `fetch`, — или `undefined`. */
function workStore(fetchFn: unknown): WorkStore | undefined {
  const hook = (fetchFn as StaticStoreHook | undefined)?.__nextGetStaticStore
  return typeof hook === 'function' ? hook()?.getStore?.() : undefined
}

/** `true` — запрос покупательницы, `false` — сборка или перерисовка ISR, `null` — не видно. */
export function liveRender(fetchFn: unknown = globalThis.fetch): boolean | null {
  const store = workStore(fetchFn)
  if (!store || typeof store.isStaticGeneration !== 'boolean') return null
  return !store.isStaticGeneration
}

/**
 * Ручка (`route.ts`) на запросе покупательницы — `true` (повторное ревью 9а8).
 * Ловушка Next 16.2.12: в ручке ответ ЖДЁТ фоновые обновления кэша данных
 * перед концом (шаблон `app-route.js` отдаёт `pendingWaitUntil` в
 * `sendResponse`, а `pipe-readable.js` ждёт его перед `res.end()`): протухшая
 * запись, обновляемая без нашего `signal`, держала бы ответ до 300 с (отсюда
 * «failed to pipe response» пачки 9а6). На страницах так не бывает — у них
 * обновления уходят во внутренний `waitUntil` сервера. Поэтому в ручках на
 * запросе кэш данных не читается вовсе (lib/admik, `admik`). Статическая ручка
 * (`sitemap.xml`) в сборке и перерисовке — не запрос: ей кэш данных можно.
 */
export function liveRouteHandler(fetchFn: unknown = globalThis.fetch): boolean {
  const store = workStore(fetchFn)
  return store?.isStaticGeneration === false && typeof store.page === 'string' && store.page.endsWith('/route')
}
