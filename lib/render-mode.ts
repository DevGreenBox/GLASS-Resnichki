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
 * Различает их та же развилка, что и в Next: `patch-fetch` спрашивает
 * `willConsumerServerCache(workUnitStore)` — правда в пререндере страниц (сборка
 * и перерисовка ISR, единица работы `prerender-legacy`), ложь на запросе
 * (`request`). Ложь и в `generateStaticParams` на сборке
 * (`build-time-generator`) — это безвредно: она читает каталог через кэш данных
 * явно (`getCatalog(…, 'params')`, ревью 9а8, мелочь 6). В серверных действиях и
 * черновиках единица работы тоже `request`.
 *
 * Next 16.2 держал развилку на `workStore.isStaticGeneration`, а `fetch` отдавал
 * наружу хранилище работы (`__nextGetStaticStore`). В Next 16.4 признака нет, и
 * разбор по нему молча отвечал бы «не видно» на всё. Публичного API для этого
 * по-прежнему нет (сверено с документацией Next 16), поэтому берём те же модули
 * и ту же функцию, что и `patch-fetch`: переименуют — упадут `tsc` и сборка, а
 * поменяют смысл — контракт в lib/render-mode.test.ts, который сверяет ответ с
 * тем, как настоящий `fetch` обходится с протухшей записью.
 *
 * Вне отрисовки — `null`, и вызывающий читает по-старому, через кэш данных:
 * «запрос» вместо «ISR» сделал бы ISR-страницы динамическими (запрос мимо кэша
 * в перерисовке — «static to dynamic» в журнале и без обновления копии), а
 * обратная ошибка — всего лишь поведение до пачки 9а8.
 *
 * Расширение `.js` в адресах нужно `node --test`: модуль исполняется и там.
 */

import { workAsyncStorage } from 'next/dist/server/app-render/work-async-storage.external.js'
import { willConsumerServerCache, workUnitAsyncStorage } from 'next/dist/server/app-render/work-unit-async-storage.external.js'

/** `true` — запрос покупательницы, `false` — сборка или перерисовка ISR, `null` — вне отрисовки. */
export function liveRender(): boolean | null {
  const unit = workUnitAsyncStorage.getStore()
  return unit ? !willConsumerServerCache(unit) : null
}

/**
 * Ручка (`route.ts`) на запросе покупательницы — `true` (повторное ревью 9а8).
 * Ловушка Next 16.2.12: в ручке ответ ЖДАЛ фоновые обновления кэша данных
 * перед концом (шаблон `app-route.js` отдавал `pendingWaitUntil` в
 * `sendResponse`, а `pipe-readable.js` ждёт его перед `res.end()`): протухшая
 * запись, обновляемая без нашего `signal`, держала бы ответ до 300 с (отсюда
 * «failed to pipe response» пачки 9а6). В Next 16.4 шаблон при серверном
 * `waitUntil` ответ больше не держит, но обновление и там идёт без нашего
 * `signal` и таймаута, поэтому в ручках на запросе кэш данных по-прежнему не
 * читается вовсе (lib/admik, `admik`). Статическая ручка (`sitemap.xml`) в сборке
 * и перерисовке — не запрос: ей кэш данных можно.
 */
export function liveRouteHandler(): boolean {
  const page = workAsyncStorage.getStore()?.page
  return liveRender() === true && typeof page === 'string' && page.endsWith('/route')
}
