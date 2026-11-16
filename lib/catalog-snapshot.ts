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
 *
 * `list` — страница списка товаров (пачка 9а8 после ревью, мелочь 3): её 404 —
 * не «товаров нет», а сбой (не тот префикс, чужой прокси, админка ещё не подняла
 * ручку): `upstream`, с повтором и прежней копией списка. Иначе один такой ответ
 * стирал копию и минуту держал «каталог недоступен» в памяти 404.
 */
export type Miss = { kind: 'upstream' | 'timeout' | 'rate' | 'refused'; retryAfter?: number; badBody?: true }

export function missOf(
  res: { ok: boolean; code?: string; data?: unknown; timedOut?: boolean; retryAfter?: number },
  valid: (data: unknown) => boolean = (d) => d !== null && d !== undefined,
  list = false,
): Miss | null {
  if (res.ok) return valid(res.data) ? null : { kind: 'upstream', badBody: true }
  switch (res.code) {
    case 'not-found':
      return list ? { kind: 'upstream' } : null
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
 * Сбой одного и того же адреса подряд — с какого момента (в памяти процесса,
 * `ReadLog`). Затянувшийся (`PERSIST_MS`) сбой — уже не «моргнула админка», а поломка
 * одной карточки: её больше не повторяют сразу и по ней не укорачивают срок
 * страниц (`pageTtl`) — иначе одна сломанная карточка навсегда держала бы
 * страницы на перерисовке раз в 15 с.
 */
export const PERSIST_MS = 10 * 60_000

/**
 * Отрицательный кэш (пачка 9а+++): адрес, упавший меньше `NEGATIVE_MS` назад,
 * не перечитывается. Неудачный ответ Next в кэш данных не кладёт, и без этого
 * одна сломанная карточка при большом трафике (корзина и оформление —
 * динамические, каждый заход читает каталог) стоила бы тысячи запросов в
 * минуту из ведра чтения ключа, а зависшая — по 12 с ожидания на каждый заход.
 * Лимит ключа (429) — не раньше его `Retry-After`.
 */
export const NEGATIVE_MS = 15_000

/**
 * Сколько держится пометка «проверка идёт» (пачка 9а4): дольше, чем ждёт
 * запрос с повтором (12 + 4 с). Висящий в памяти признак не должен навсегда
 * отвечать за адрес, если запрос почему-то не вернулся.
 */
export const CHECK_MS = 20_000

/** Столько адресов каталога держит память удачных ответов: каталог — до ~600. */
export const GOOD_MAX = 2_000

/**
 * Память ответа «товара нет» (404, пачка 9а8, С-3): столько адрес не
 * перечитывается, а получает тот же ответ. Next не-2xx в кэш данных не кладёт,
 * а список товаров помнит снятый slug весь свой срок кэша, — и каждый сбор
 * каталога (на динамических корзине и оформлении — каждый заход) спрашивал
 * карточку снова: ~370 запросов в минуту на один снятый товар при 50
 * покупательницах. Смысл «снят» не меняется: это тот же ответ админки, не
 * старше окна. Товар, вернувшийся в продажу, виден не позже чем через окно.
 * Срок задаёт вызывающий (lib/admik-catalog — не дольше срока кэша каталога).
 */
export const GONE_MS = 60_000

/**
 * Срок кэша каталога в секундах из `ADMIK_CATALOG_TTL` (по умолчанию 5 минут):
 * одно правило для каталога, реквизитов и соответствий slug → uuid.
 */
export function catalogTtl(raw: string | undefined): number {
  const n = Number(raw)
  return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : 300
}

/** Дольше этого реквизиты и контакты не кэшируются: подсказка админки обещает «в течение минуты». */
export const SETTINGS_TTL_MAX = 60

/**
 * Срок кэша реквизитов и контактов (`GET /settings`) в секундах: как у
 * каталога, но не дольше минуты (пачка 16). Тестировщик сохранил соцсети в
 * админке и стёр их через 1 мин 40 с — при пяти минутах кэша сайт их так и не
 * показал. Подсказка в админке обещает «появится на сайте в течение минуты».
 */
export function settingsTtl(raw: string | undefined): number {
  return Math.min(catalogTtl(raw), SETTINGS_TTL_MAX)
}

/**
 * Окно памяти 404 при сроке кэша `ttl` секунд (пачка 9а8 после ревью, мелочь 4):
 * минута, но не дольше срока кэша — одно правило везде. Иначе при сроке меньше
 * минуты вернувшийся в продажу товар каталог уже показывал бы, а расчёт ещё
 * до минуты отвечал бы «снято».
 */
export function goneWindow(ttl: number): number {
  return Math.min(ttl * 1000, GONE_MS)
}

/**
 * Старше этого копию не показываем (пачка 9а5): долгий сбой админки не должен
 * выдавать за нынешние цены и наличие многочасовой давности. Старше — как
 * «не загрузилось» (карточка) или «каталог недоступен» (список).
 */
export const GOOD_MAX_AGE_MS = 6 * 3_600_000

type BadEntry = { first: number; last: number; started: number; miss: Miss }

/** Ответ «товара нет»: когда запрос ушёл и сам ответ — его и отдаём в окне. */
type GoneEntry = { started: number; res: unknown }

/**
 * Чтения адресов каталога в памяти процесса (пачка 9а4): последний УДАЧНЫЙ
 * ответ по каждому адресу, сбои подряд и идущие проверки.
 *
 * Почему удачный ответ — свой, а не только в кэше данных Next. Next отдаёт
 * протухшую запись сразу и обновляет её в фоне, но в перерисовке ISR он
 * перечитывает протухшую запись сам и при сбое старую копию не отдаёт. Сбой
 * записывался в отрицательный кэш, и следующие 15 с динамические корзина,
 * оформление, расчёт и заказ получали «не загрузилось» без запроса — хотя
 * раньше спокойно отдавали протухшую копию. Один 502 админки в момент
 * перерисовки (или её перезапуск при выкатке) — и 15 с у всех заказ «магазин
 * не ответил», корзина из заглушек.
 *
 * Теперь: адрес, у которого был удачный ответ, при сбое, в окне отрицательного
 * кэша и пока идёт проверка отдаёт его — как Next отдавал протухшую копию.
 * Отрицательный кэш («не загрузилось» без запроса) — только для адресов, у
 * которых удачного ответа ещё не было. Ответ по существу «товара нет» (404)
 * удачную копию сносит: снятый товар не должен воскреснуть при следующем
 * сбое.
 *
 * Гонки разводятся временем начала запроса: удачный ответ, начатый позже
 * сбоя, сбоем не перетирается, и наоборот — старый удачный ответ не стирает
 * более свежий сбой. Сама копия заменяется только более новой по времени
 * данных (`Date` ответа, пачка 9а5): кэш данных Next отдаёт и старые ответы,
 * и чтение, начатое позже, могло принести данные старше уже имеющихся.
 *
 * Копия старше `GOOD_MAX_AGE_MS` не отдаётся вовсе.
 *
 * Ответ «товара нет» помнится `GONE_MS` (пачка 9а8, С-3): в окне адрес не
 * перечитывается, а получает тот же ответ (`before`). Удачный ответ, начатый
 * раньше этого 404 и вернувшийся после него, копию не воскрешает.
 */
export class ReadLog {
  private good = new Map<string, { at: number; data: unknown }>()
  private bad = new Map<string, BadEntry>()
  private gone = new Map<string, GoneEntry>()
  private checking = new Map<string, number>()
  /** Идущие запросы по адресу — к ним присоединяются параллельные (`readThrough`). */
  private flights = new Map<string, Promise<unknown>>()

  /** Идущий запрос по адресу, если он есть (склейка параллельных, пачка 9а6). */
  flight(key: string): Promise<unknown> | undefined {
    return this.flights.get(key)
  }
  /** Запрос по адресу ушёл / вернулся. */
  fly(key: string, run: Promise<unknown>): void {
    this.flights.set(key, run)
  }
  land(key: string, run: Promise<unknown>): void {
    if (this.flights.get(key) === run) this.flights.delete(key)
  }

  /**
   * Удачная копия, чьим данным меньше `ms` (по времени данных), — или
   * `undefined`. Для ручек расчёта и заказа (пачка 9а6): такая копия свежа
   * так же, как запись кэша данных Next, а запроса в кэш данных нет — и нет
   * его фонового обновления, которого Next ждёт перед концом ответа.
   */
  young(key: string, now: number, ms: number): { data: unknown } | undefined {
    const g = this.good.get(key)
    return g && now - g.at >= 0 && now - g.at < ms ? { data: g.data } : undefined
  }

  /**
   * Удачная копия, которую ещё можно показать (`GOOD_MAX_AGE_MS`), с временем
   * её данных, — для чтения на запросе покупательницы (`readLive`, пачка 9а8).
   */
  copy(key: string, now: number): { at: number; data: unknown } | undefined {
    const g = this.fresh(key, now)
    return g ? { at: g.at, data: g.data } : undefined
  }

  /**
   * Что отдать без запроса — или `null`, спрашивать. «Товара нет» моложе
   * `goneMs` — тот же ответ (`gone`, пачка 9а8). Пока идёт проверка адреса или
   * он в окне отрицательного кэша: удачный ответ, если был, иначе тот же
   * сбой. Иначе адрес проверяют (`start`). `checkKey` — чья проверка в счёт:
   * у чтений на запросе покупательницы своя (`readLive`, пачка 9а8), иначе их
   * фоновое обновление, идущее раз в срок кэша по всем карточкам сразу,
   * подсовывало бы совпавшей перерисовке ISR старую копию вместо её чтения.
   */
  before(
    key: string,
    now: number,
    goneMs = GONE_MS,
    checkKey = key,
  ):
    | { gone: unknown }
    | { good: unknown; miss?: Miss & { persistent: boolean } }
    | { miss: Miss & { persistent: boolean } }
    | null {
    const gone = this.gone.get(key)
    if (gone && now - gone.started >= 0 && now - gone.started < goneMs) return { gone: gone.res }
    const check = this.checking.get(checkKey)
    const inCheck = check !== undefined && now - check < CHECK_MS
    const b = this.bad.get(key)
    const inWindow = b !== undefined && now - b.last < negativeWindow(b.miss)
    if (!inCheck && !inWindow) return null
    const g = this.fresh(key, now)
    const miss = b ? { ...b.miss, persistent: now - b.first >= PERSIST_MS } : undefined
    if (g) return { good: g.data, ...(miss ? { miss } : {}) }
    if (miss) return { miss }
    return null
  }

  /** Проверка адреса (`checkKey`, см. `before`) началась: остальным пока — прежний ответ. */
  start(key: string, now: number): void {
    this.checking.set(key, now)
  }

  /** Проверка по `checkKey`, начатая в `started`, закончилась (более новую не трогаем). */
  finish(checkKey: string, started: number): void {
    this.done(checkKey, started)
  }

  /**
   * Админка ответила: `data` — удачный ответ, `undefined` — «товара нет»
   * (404): прежний удачный сносится. `started` — когда запрос ушёл, `at` —
   * когда админка отдала эти данные (`Date` ответа; из кэша данных Next —
   * время исходного ответа); копия меняется, только если `at` новее.
   */
  answer(key: string, started: number, data: unknown, at = started): void {
    const g = this.good.get(key)
    const gone = this.gone.get(key)
    // Удачный ответ, начатый раньше более нового «товара нет», снятый товар не
    // воскрешает (пачка 9а8); начатый позже — снимает память 404.
    const afterGone = !gone || gone.started <= started
    if (data !== undefined && gone && afterGone) this.gone.delete(key)
    if ((!g || g.at <= at) && (data === undefined || afterGone)) {
      this.good.delete(key)
      if (data !== undefined) {
        this.good.set(key, { at, data })
        if (this.good.size > GOOD_MAX) this.good.delete(this.good.keys().next().value as string)
      }
    }
    const b = this.bad.get(key)
    if (b && b.started <= started) this.bad.delete(key)
  }

  /**
   * Админка ответила «товара нет» (404) на запрос, ушедший в `started`: копия
   * сносится (`answer`), а сам ответ `res` помнится, и в окне (`before`,
   * `goneMs`) адрес получает его без запроса (пачка 9а8, С-3).
   */
  notFound(key: string, started: number, res: unknown): void {
    this.answer(key, started, undefined)
    const gone = this.gone.get(key)
    if (gone && gone.started > started) return
    this.gone.delete(key)
    this.gone.set(key, { started, res })
    if (this.gone.size > GOOD_MAX) this.gone.delete(this.gone.keys().next().value as string)
  }

  /**
   * Сбой адреса: запрос ушёл в `started`, вернулся в `now`. Удачный ответ,
   * начатый позже, сбоем не перетирается. Возвращает прежний удачный ответ
   * (`good`, если был) и затянулся ли сбой.
   */
  fail(key: string, started: number, now: number, miss: Miss): { good?: { data: unknown }; persistent: boolean } {
    const g = this.good.get(key)
    const prev = this.bad.get(key)
    const first = prev?.first ?? started
    if (!(g && g.at > started) && !(prev && prev.started > started)) {
      this.bad.set(key, { first, last: now, started, miss })
    }
    const shown = this.fresh(key, now)
    return { ...(shown ? { good: { data: shown.data } } : {}), persistent: now - first >= PERSIST_MS }
  }

  /** Копия, которую ещё можно показать (`GOOD_MAX_AGE_MS`). */
  private fresh(key: string, now: number): { at: number; data: unknown } | undefined {
    const g = this.good.get(key)
    return g && now - g.at < GOOD_MAX_AGE_MS ? g : undefined
  }

  /** Сбой затянулся, если он сейчас повторится. */
  persistent(key: string, now: number): boolean {
    const first = this.bad.get(key)?.first
    return first !== undefined && now - first >= PERSIST_MS
  }

  /** Проверка, начатая в `started`, закончилась (более новую не трогаем). */
  private done(key: string, started: number): void {
    const check = this.checking.get(key)
    if (check !== undefined && check <= started) this.checking.delete(key)
  }
}

/** Окно отрицательного кэша сбоя: у лимита — не раньше его `Retry-After`. */
function negativeWindow(miss: Miss): number {
  return miss.kind === 'rate' ? Math.max(NEGATIVE_MS, (miss.retryAfter ?? 0) * 1000) : NEGATIVE_MS
}

/** Ответ админки — то, что о нём нужно чтению (`readThrough`). */
type Answer = { ok: boolean; code?: string; data?: unknown; timedOut?: boolean; retryAfter?: number; fetchedAt?: number }

/** Что вернуло чтение адреса каталога (`readThrough`). */
export type ReadResult<R> =
  | { kind: 'fresh'; res: R }
  | { kind: 'good'; data: unknown; miss?: Miss & { persistent: boolean } }
  | { kind: 'miss'; res: R | null; miss: Miss & { persistent: boolean; cached?: true } }

/** Как читать адрес (`readThrough`, `readLive`). */
export type ReadOpts = {
  valid?: (data: unknown) => boolean
  list?: boolean
  staleMs?: number
  goneMs?: number
  flight?: string
  now?: () => number
}

/**
 * Чтение адреса каталога через память процесса (`ReadLog`).
 *
 * - `fresh` — ответ админки как есть (удачный или «товара нет»);
 * - `good` — прежний удачный ответ: админка сейчас не ответила, адрес в окне
 *   отрицательного кэша или его уже проверяют; `miss` — почему (если сбой
 *   был): по нему страница ставит короткий срок. Это копия, а не свежее
 *   чтение: список из неё «прочитанным» для чистки корзин не считается
 *   (`snapshotState`, `listFresh`);
 * - `miss` — не прочитано, а удачного ответа не было; `res` — ответ, если
 *   запрос был (`cached` — его не было).
 *
 * `ask(retry)` — запрос в админку: `null` — первый, `'same'` — повтор с тем
 * же сроком кэша, `'short'` — с коротким (ответ 200 не того тела,
 * `retryNow`). Время — `now`, чтобы правило проверялось тестом.
 *
 * `staleMs` — старше этого (по времени данных `fetchedAt`) ответ — не свежее
 * чтение, а копия (пачка 9а6): на динамических страницах и в ручках Next
 * отдаёт протухшую запись кэша данных сразу, а при долгом сбое — любого
 * возраста. Такой ответ показывают, но по нему не чистят корзины и не
 * говорят «снято» (`good`), а старше `GOOD_MAX_AGE_MS` — не показывают вовсе.
 *
 * `goneMs` — сколько помнится ответ «товара нет» (`GONE_MS`, пачка 9а8): в окне
 * он отдаётся как `fresh` без запроса. `flight` — ключ склейки и пометки
 * «проверка идёт», если он не совпадает с адресом: чтения на запросе
 * покупательницы (`readLive`) склеиваются и ждут проверки только между собой.
 */
export async function readThrough<R extends Answer>(
  log: ReadLog,
  key: string,
  ask: (retry: null | 'same' | 'short') => Promise<R>,
  opts: ReadOpts = {},
): Promise<ReadResult<R>> {
  type Result = ReadResult<R>
  const now = opts.now ?? Date.now
  const flightKey = opts.flight ?? key
  const started = now()
  const early = log.before(key, started, opts.goneMs, flightKey)
  if (early && 'gone' in early) return { kind: 'fresh', res: early.gone as R }
  if (early && 'good' in early) return { kind: 'good', data: early.good, ...(early.miss ? { miss: early.miss } : {}) }
  if (early && 'miss' in early) return { kind: 'miss', res: null, miss: { ...early.miss, cached: true } }
  /*
    Склейка (пачка 9а6, Н-1): по этому адресу запрос уже идёт — ждём его и
    берём его ответ, а не шлём свой. Раньше адрес, который процесс ещё ни
    разу не прочитал, при зависшей админке ждал по 12 с каждым заходом, и
    каждый отправлял в неё свой запрос. Ожидание ограничено тем же сроком,
    что пометка проверки (`CHECK_MS`): дольше — как зависание.
  */
  const flying = log.flight(flightKey)
  if (flying) {
    let timer: ReturnType<typeof setTimeout> | undefined
    const hung = new Promise<Result>((resolve) => {
      timer = setTimeout(
        () => resolve({ kind: 'miss', res: null, miss: { kind: 'timeout', persistent: false, cached: true } }),
        CHECK_MS,
      )
    })
    try {
      return await Promise.race([flying as Promise<Result>, hung])
    } finally {
      clearTimeout(timer)
    }
  }
  const run = (async (): Promise<Result> => {
    log.start(flightKey, started)
    try {
      return await askAdmin()
    } finally {
      log.finish(flightKey, started)
    }
  })()
  log.fly(flightKey, run)
  try {
    return await run
  } finally {
    log.land(flightKey, run)
  }

  async function askAdmin(): Promise<Result> {
    let res = await ask(null)
    let miss = missOf(res, opts.valid, opts.list)
    if (miss && retryNow(miss, log.persistent(key, now()), opts.list)) {
      res = await ask(miss.badBody ? 'short' : 'same')
      miss = missOf(res, opts.valid, opts.list)
    }
    if (!miss) {
      const at = res.fetchedAt ?? started
      if (res.ok) log.answer(key, started, res.data, at)
      else log.notFound(key, started, res)
      const age = now() - at
      if (res.ok && opts.staleMs !== undefined && age > opts.staleMs) {
        // Протухшая запись кэша данных: показать — копией, судить по ней нельзя;
        // старше шести часов — как не загрузилось (без записи в сбои: Next её
        // уже обновляет в фоне).
        if (age >= GOOD_MAX_AGE_MS) return { kind: 'miss', res, miss: { kind: 'upstream', persistent: false } }
        return { kind: 'good', data: res.data }
      }
      return { kind: 'fresh', res }
    }
    const failed = log.fail(key, started, now(), miss)
    if (failed.good) return { kind: 'good', data: failed.good.data, miss: { ...miss, persistent: failed.persistent } }
    return { kind: 'miss', res, miss: { ...miss, persistent: failed.persistent } }
  }
}

/** Ключ склейки чтений на запросе покупательницы (`readLive`): свой, не общий с перерисовкой ISR. */
export const LIVE_FLIGHT = 'live:'

/** Сколько фоновых обновлений (`readLive`) идут к админке одновременно — на процесс, как `CONCURRENCY` каталога. */
export const REFRESH_LANES = 8

/** Запас мест сверх `REFRESH_LANES` — только первоочередным обновлениям: список, реквизиты, лента (П-2). */
export const LANES_RESERVE = 2

/**
 * Сколько обычное фоновое обновление (карточка, соответствие) ждёт места
 * (повторное ревью 9а8, П-2): его никто не ждёт, копия уже отдана, а следующий
 * заход попросит снова. Первоочередные ждут `CHECK_MS`.
 */
export const LANE_WAIT_MS = 4_000

/**
 * Места для фоновых обновлений (пачка 9а8 после ревью, мелочь 1). Копии одного
 * языка протухают вместе, и без мест первый же заход после срока кэша запускал
 * обновления всех карточек разом — 49 запросов на язык при 47 товарах, ~600 при
 * потолке каталога на трёх языках, а против зависшей админки — столько же
 * сокетов на 12 с в каждом окне. Теперь их не больше `max` одновременно;
 * остальные ждут места в очереди, а ждущее дольше `waitMs` просто пропускается:
 * фоновое обновление не обязательно, копию уже отдали, следующий заход
 * попросит снова. `has` — адрес уже ждёт места или обновляется: второго в
 * очередь не ставим.
 *
 * Одна на процесс — у вызывающего на `processState`.
 */
export class Lanes {
  private busy = 0
  /** Очереди: первоочередная (список, реквизиты, лента) и обычная (карточки, соответствия). */
  private queues: { first: { go: () => void }[]; rest: { go: () => void }[] } = { first: [], rest: [] }
  private keys = new Set<string>()
  private readonly max: number
  private readonly waitMs: number
  private readonly reserve: number

  /**
   * `max` мест на всех, сверх них `reserve` — только первоочередным (повторное
   * ревью 9а8, П-2): висящие карточки занимают все обычные места по 12 с, и без
   * запаса обновление списка вставало за ними в очередь и пропускалось через
   * `waitMs` — раз за разом: новинка доезжала до корзины через 63–363 с вместо
   * срока кэша, снятое не чистилось. Первоочередные и в очереди идут первыми.
   */
  constructor(max = REFRESH_LANES, waitMs = CHECK_MS, reserve = LANES_RESERVE) {
    this.max = max
    this.waitMs = waitMs
    this.reserve = reserve
  }

  has(key: string): boolean {
    return this.keys.has(key)
  }

  /** Сейчас идут / ждут места — для тестов и журнала. */
  load(): { busy: number; queued: number } {
    return { busy: this.busy, queued: this.queues.first.length + this.queues.rest.length }
  }

  /**
   * `fn`, когда освободится место; ждать дольше `waitMs` (своего или общего) не
   * будет — тогда `undefined`, без запуска. `first` — первоочередное: ему
   * доступен запас мест, и из очереди его берут раньше.
   */
  run<T>(key: string, fn: () => Promise<T>, opts: { first?: boolean; waitMs?: number } = {}): Promise<T | undefined> {
    this.keys.add(key)
    const queue = opts.first ? this.queues.first : this.queues.rest
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      const go = () => {
        clearTimeout(timer)
        this.busy += 1
        Promise.resolve()
          .then(fn)
          .then(resolve, () => resolve(undefined))
          .finally(() => {
            this.busy -= 1
            this.keys.delete(key)
            this.next()
          })
      }
      if (this.busy < this.max + (opts.first ? this.reserve : 0)) return go()
      const entry = { go }
      queue.push(entry)
      timer = setTimeout(() => {
        const i = queue.indexOf(entry)
        if (i === -1) return
        queue.splice(i, 1)
        this.keys.delete(key)
        resolve(undefined)
      }, opts.waitMs ?? this.waitMs)
      // Ожидание места не держит процесс (и `node --test`) живым.
      ;(timer as { unref?: () => void }).unref?.()
    })
  }

  /** Место освободилось: первоочередные — первыми, им же доступен запас. */
  private next(): void {
    if (this.queues.first.length && this.busy < this.max + this.reserve) this.queues.first.shift()?.go()
    else if (this.queues.rest.length && this.busy < this.max) this.queues.rest.shift()?.go()
  }
}

/**
 * Чтение адреса каталога на запросе покупательницы: динамические страницы
 * (корзина, оформление, «заказ принят», «Мои заказы» — каталог им приходит
 * через макет) и ручки расчёта и заказа (пачка 9а8, Б-1, С-2). Кэш данных
 * Next здесь не участвует вовсе.
 *
 * Почему. На динамическом рендере Next отдаёт протухшую запись кэша данных
 * сразу и обновляет её в фоне — каждым просмотром, заставшим запись
 * протухшей, и без нашего `signal` («don't pass through signal when
 * revalidating»: таймаут 12 с на обновление не действует, оно висит до
 * `headersTimeout` undici, 300 с), а перед концом ответа ждёт эти обновления
 * (`pendingRevalidates`). Одна зависшая карточка держала корзину, оформление,
 * расчёт и заказ у всех минут на пять, а 50 одновременных корзин после срока
 * кэша слали в админку 2450 запросов мимо склейки и отрицательного кэша.
 *
 * Теперь каталог для таких запросов — память процесса (`ReadLog`):
 * - копия моложе `youngMs` (срок кэша каталога) — `young`: свежа так же, как
 *   запись кэша данных (пачка 9а6), по ней судят о составе;
 * - копия старше — отдаётся сразу копией (`good`: показать можно, судить о
 *   составе нельзя, пачка 9а5), а адрес обновляется одним запросом в фоне,
 *   вне ответа, через `readThrough` — с той же склейкой, отрицательным кэшем
 *   и памятью «товара нет»; пока адрес в окне сбоя или его проверяют,
 *   обновления нет;
 * - копии нет — обычное чтение (`readThrough`), его ответ ждём.
 * `ask` — запрос мимо кэша данных, со своим таймаутом. Склейка — только с
 * такими же чтениями (`LIVE_FLIGHT`): обновление записи кэша данных в
 * перерисовке ISR идёт без нашего таймаута, и ждать его здесь незачем.
 * `onRefresh` — фоновое обновление ушло (для тестов и журнала).
 */
export async function readLive<R extends Answer>(
  log: ReadLog,
  key: string,
  ask: (retry: null | 'same' | 'short') => Promise<R>,
  opts: ReadOpts & {
    youngMs: number
    /** Места фоновых обновлений (`Lanes`): без них обновление уходит сразу. */
    lanes?: Lanes
    /** Первоочередное обновление (список, реквизиты, лента): запас мест и начало очереди (П-2). */
    first?: boolean
    /** Сколько обновление ждёт места; по умолчанию — у первоочередных `CHECK_MS`, у остальных `LANE_WAIT_MS`. */
    laneWaitMs?: number
    onRefresh?: (run: Promise<ReadResult<R> | undefined>) => void
  },
): Promise<ReadResult<R> | { kind: 'young'; data: unknown }> {
  const now = opts.now ?? Date.now
  const through = { ...opts, flight: LIVE_FLIGHT + key }
  const t = now()
  const copy = log.copy(key, t)
  if (!copy) return readThrough(log, key, ask, through)
  if (log.young(key, t, opts.youngMs)) return { kind: 'young', data: copy.data }
  const early = log.before(key, t, opts.goneMs, through.flight)
  if (early && 'gone' in early) return { kind: 'fresh', res: early.gone as R }
  if (!early && !log.flight(through.flight) && !opts.lanes?.has(through.flight)) {
    // Пока ждали места, адрес мог обновить другой — тогда спрашивать незачем.
    const refresh = () =>
      log.young(key, now(), opts.youngMs) ? Promise.resolve(undefined) : readThrough(log, key, ask, through)
    const run = opts.lanes
      ? opts.lanes.run(through.flight, refresh, {
          first: opts.first,
          waitMs: opts.laneWaitMs ?? (opts.first ? CHECK_MS : LANE_WAIT_MS),
        })
      : refresh()
    // Ответ его не ждёт. readThrough не бросает (admik тоже), но фоновое
    // обещание без обработчика при исключении уронило бы процесс.
    run.catch(() => {})
    opts.onRefresh?.(run)
  }
  const miss = early && 'miss' in early ? early.miss : undefined
  return { kind: 'good', data: copy.data, ...(miss ? { miss } : {}) }
}

/**
 * Чтение на запросе покупательницы со сроком кэша `youngMs` (пачка 9а8): срок
 * больше нуля — `readLive` (копия сначала, обновление в фоне); срок 0 — «без
 * кэша» (мелочь 7 ревью): каждое чтение — к админке через `readThrough` со
 * склейкой `LIVE_FLIGHT`, копия из памяти — только при сбое, как до пачки при
 * `revalidate: 0`. Иначе с нулевым сроком каждое чтение, кроме первого, было бы
 * копией: каталог никогда не свежий, корзины не чистятся, новинка в расчёте — 502.
 */
export function readOnRequest<R extends Answer>(
  log: ReadLog,
  key: string,
  ask: (retry: null | 'same' | 'short') => Promise<R>,
  opts: Parameters<typeof readLive<R>>[3],
): Promise<ReadResult<R> | { kind: 'young'; data: unknown }> {
  return opts.youngMs > 0 ? readLive(log, key, ask, opts) : readThrough(log, key, ask, { ...opts, flight: LIVE_FLIGHT + key })
}

/**
 * Чтение → ответ в виде ответа админки — для тех, кому судить по копии не о чем
 * (реквизиты продавца, lib/admik-seller): копия любого возраста (до
 * `GOOD_MAX_AGE_MS`) — как удачный ответ; сбой с ответом — он сам; сбой без
 * запроса (окно, склейка не дождалась) — 502 `upstream`.
 */
export function asAnswer<R extends Answer>(
  got: ReadResult<R> | { kind: 'young'; data: unknown },
): R | { ok: true; status: number; data: unknown } | { ok: false; status: number; code: 'upstream' } {
  if (got.kind === 'fresh') return got.res
  if (got.kind === 'miss') return got.res ?? { ok: false, status: 502, code: 'upstream' }
  return { ok: true, status: 200, data: got.data }
}

/**
 * Свежий ответ на запросе покупательницы — когда по копии судить нельзя
 * (пачка 9а8 после ревью, Р-1: соответствие slug → uuid для расчёта и
 * заказа). Копия моложе `youngMs` — `young`, сразу. Старше — ждём обновление
 * адреса (уже идущее или своё, с той же склейкой `LIVE_FLIGHT`), но не дольше
 * `waitMs`. Свежее пришло — `fresh`. Свежее НЕ удалось — не дождались, адрес в
 * окне сбоя (сразу, без ожидания), обновление упало — копия (`good` с
 * причиной), а не «нет» (повторное ревью, П-1): «свежее сказало другое» и
 * «свежего нет» — разное, и решает вызывающий (lib/item-refs: заказ по копии
 * оформляется, «снято» по ней не говорится). Копии нет — обычное чтение
 * (`readThrough`).
 */
export async function readFresh<R extends Answer>(
  log: ReadLog,
  key: string,
  ask: (retry: null | 'same' | 'short') => Promise<R>,
  opts: ReadOpts & { youngMs: number; waitMs: number },
): Promise<ReadResult<R> | { kind: 'young'; data: unknown }> {
  const now = opts.now ?? Date.now
  const through = { ...opts, flight: LIVE_FLIGHT + key }
  const t = now()
  const copy = log.copy(key, t)
  if (!copy) return readThrough(log, key, ask, through)
  if (log.young(key, t, opts.youngMs)) return { kind: 'young', data: copy.data }
  const early = log.before(key, t, opts.goneMs, through.flight)
  if (early && 'gone' in early) return { kind: 'fresh', res: early.gone as R }
  let run = log.flight(through.flight) as Promise<ReadResult<R>> | undefined
  if (!run) {
    // Окно сбоя: спросить сейчас нельзя — свежего нет, отдаём копию с причиной.
    if (early && 'miss' in early && early.miss) return { kind: 'good', data: copy.data, miss: early.miss }
    run = readThrough(log, key, ask, through)
    run.catch(() => {})
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<ReadResult<R>>((resolve) => {
    timer = setTimeout(
      () => resolve({ kind: 'good', data: copy.data, miss: { kind: 'timeout', persistent: false } }),
      opts.waitMs,
    )
  })
  try {
    const got = await Promise.race([run, late])
    // Склейка не дождалась или копия к этому времени сменилась — свежего нет, копия та, что была.
    return got.kind === 'miss' ? { kind: 'good', data: copy.data, miss: got.miss } : got
  } finally {
    clearTimeout(timer)
  }
}

/* ─── Чтение глазами сборки каталога ──────────────────────────────────── */

/**
 * Адрес каталога, как его видит сборка каталога (lib/admik-catalog, `read`):
 * `res` — ответ (у копии и молодой копии — как удачный 200), `miss` — не
 * прочитан и почему, `copy` — это копия из памяти (`good`): показать можно, а
 * судить по ней о составе — нет (пачка 9а5); `copy.miss` — почему не спросили
 * или не дождались. Молодая копия (`young`, моложе срока кэша) — свежая (9а6).
 */
export type Outcome = {
  res: { ok: boolean; status?: number; code?: string; data?: unknown }
  miss: (Miss & { persistent: boolean; cached?: true }) | null
  copy?: { miss?: Miss & { persistent: boolean } }
}

export function outcomeOf<R extends Answer & { status?: number }>(
  got: ReadResult<R> | { kind: 'young'; data: unknown },
): Outcome {
  if (got.kind === 'young') return { res: { ok: true, status: 200, data: got.data }, miss: null }
  if (got.kind === 'fresh') return { res: got.res, miss: null }
  if (got.kind === 'good') {
    return { res: { ok: true, status: 200, data: got.data }, miss: null, copy: got.miss ? { miss: got.miss } : {} }
  }
  return { res: got.res ?? { ok: false, status: 502, code: 'upstream' }, miss: got.miss }
}

/**
 * Страницы списка товаров (по `pageSize`, не больше `max` товаров) → список
 * slug-ов в порядке админки. `done` — читать дальше нечего: страница короче
 * полной, сбой или потолок (`truncated`: хвоста витрина не видела). Страница
 * списка — только массив: ответ 200 без него — сбой, а не «товаров нет».
 * `fresh` — все страницы — ответы админки, а не копия (`snapshotState`,
 * `listFresh`, пачка 9а5); `miss` — сбой или почему страница из копии.
 */
export function listOf(
  pages: readonly Outcome[],
  pageSize: number,
  max: number,
): {
  done: boolean
  slugs: string[]
  ok: boolean
  truncated: boolean
  fresh: boolean
  miss: (Miss & { persistent: boolean; cached?: true }) | null
} {
  const slugs: string[] = []
  let fresh = true
  let copyMiss: (Miss & { persistent: boolean }) | null = null
  for (const { res, miss, copy } of pages) {
    if (miss || !res.ok || !Array.isArray(res.data)) {
      return { done: true, slugs, ok: false, truncated: false, fresh, miss: miss ?? { kind: 'refused', persistent: false } }
    }
    if (copy) {
      fresh = false
      copyMiss = copy.miss ?? copyMiss
    }
    for (const row of res.data as { slug?: unknown }[]) {
      const slug = typeof row?.slug === 'string' ? row.slug.trim() : ''
      if (slug) slugs.push(slug)
    }
    if (res.data.length < pageSize) return { done: true, slugs, ok: true, truncated: false, fresh, miss: copyMiss }
  }
  const truncated = pages.length * pageSize >= max
  return { done: truncated, slugs, ok: true, truncated, fresh, miss: copyMiss }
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
 * `listOk` — список прочитан до конца и каждая страница — массив; `listFresh` —
 * все его страницы — ответы админки, а не копия из памяти процесса (`ReadLog`,
 * пачка 9а5): по копии каталог показывают, но корзины не чистят, 404 не
 * отдают и «снято» не говорят — в копии может не быть товара, заведённого
 * после неё; `truncated` —
 * товаров больше, чем витрина держит (`CATALOG_MAX`), и хвост мы не видели;
 * `listed` — сколько slug-ов в списке; `products` — сколько из них стали
 * товарами витрины; `unread` — slug-и несчитанных карточек.
 *
 * `ok` — как и раньше: список прочитан, но ни одной карточки — для витрины
 * это та же беда связи, что и неотвеченный список.
 */
export function snapshotState(args: {
  listOk: boolean
  listFresh: boolean
  truncated: boolean
  listed: number
  products: number
  unread: readonly string[]
}): SnapshotState {
  const ok = args.listOk && (args.products > 0 || args.listed === 0)
  const known = args.listOk && args.listFresh && !args.truncated && args.listed > 0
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
