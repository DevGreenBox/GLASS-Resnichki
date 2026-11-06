'use client'

import { createContext, useCallback, useContext, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import {
  COUNTRIES,
  CURRENCIES,
  NO_RATES,
  type Currency,
  type Locale,
  type ShopRates,
  pickCountry,
  shownPrice,
} from '@/lib/i18n'
import { useCatalog } from '@/components/CatalogProvider'
import { STORE_KEY, dropSent, parseStore, rereadStore, type StoreSignal } from '@/lib/store-sync'
import { storedPromo } from '@/lib/checkout-pay'
import { purgeAgainst } from '@/lib/catalog-snapshot'

/** Коды стран витрины — для разбора хранилища (`parseStore`). */
const COUNTRY_CODES = COUNTRIES.map((c) => c.code)

/**
 * Состояние витрины: корзина, избранное, валюта, страна, промокод.
 *
 * Промокод — тот, что покупатель применил кнопкой «Применить», любой: своего
 * списка у витрины нет, действует ли код и какая по нему скидка — отвечает
 * расчёт админки в корзине и на оформлении (lib/checkout-pay, `promoView`).
 * Хранится вместе с корзиной: переживает перезагрузку оформления и переход
 * между корзиной и оформлением (аудит A-09), а уходит вместе с ней — после
 * заказа (`clear`).
 *
 * Всё держится в localStorage — так требует бриф для гостя. Точка синхронизации
 * с бэкендом после авторизации одна: `hydrate`.
 *
 * Хранилище читается при монтировании и перечитывается, когда память вкладки
 * могла от него отстать: страница разморожена из bfcache или хранилище
 * поменяла другая вкладка (lib/store-sync).
 */

/**
 * Строка корзины. `name` — название товара на языке страницы, где его
 * положили (пачка 9а++): им корзина и оформление называют строку, чью
 * карточку админка сейчас не отдала (lib/store-sync, `StoredLine`). `at` —
 * когда положили (пачка 9а5): молодую строку чистка не трогает.
 */
export type CartLine = { id: string; variant: string; qty: number; name?: string; at?: number }

type Store = {
  cart: CartLine[]
  favorites: string[]
  currency: Currency
  country: string
  /** Применённый промокод — как ввёл покупатель, без пробелов по краям; `null` — нет. */
  promo: string | null
  /**
   * `name` — название, если каталог его не знает: «Вернуть» после удаления
   * строки, чья карточка не загрузилась, возвращает её с прежним названием.
   */
  add: (id: string, variant: string, qty?: number, name?: string) => void
  setQty: (id: string, variant: string, qty: number) => void
  remove: (id: string, variant: string) => void
  /**
   * После заказа: `sent` — строки, ушедшие в заказ, — уходят из корзины, а
   * остальные (несчитанные, которых в заказе не было) остаются; без `sent` —
   * корзина целиком.
   */
  clear: (sent?: readonly { id: string; variant: string }[]) => void
  toggleFavorite: (id: string) => void
  setCurrency: (c: Currency) => void
  /** Регион подтверждён покупателем. */
  regionAsked: boolean
  confirmRegion: (code: string) => void
  setCountry: (code: string) => void
  /** Применить код; пустой — снять промокод. */
  applyPromo: (code: string) => void
  clearPromo: () => void
  /**
   * Цена прайса в валюте витрины: в рублях — как есть, в другой валюте — со
   * знаком «≈» (`shownPrice`): спишут всё равно рубли. Цены нет (0) — пустая
   * строка.
   */
  price: (rub: number) => string
  /**
   * Курсы админки (`GET /payments/options` → `rates`, сквозная проверка сдачи,
   * С-1): по ним — цены, итог корзины и фильтр цены; курса валюты нет —
   * запасной, и подпись «ориентировочно» (lib/i18n, `rateKind`).
   */
  rates: ShopRates
  count: number
  /** Растёт при каждом добавлении. Нужен, чтобы счётчик в шапке отозвался. */
  addedAt: number
  ready: boolean
}

const Ctx = createContext<Store | null>(null)

/**
 * Строки и отметки моложе срока кэша списка (+ минута запаса) чистка не
 * трогает (пачка 9а5, С-1): у каждого языка свой срок кэша, и список /ru мог
 * ещё не узнать новинку, положенную на /en, — после перехода строка
 * пропадала. Старше — сверяются, как раньше; без времени — тоже.
 */
function youngFor(listTtl: number): { now: number; ms: number } {
  return { now: Date.now(), ms: (listTtl + 60) * 1000 }
}

export function StoreProvider({
  locale,
  rates = NO_RATES,
  children,
}: {
  locale: Locale
  /** Курсы валют из админки; страница их читает на сервере (lib/admik-rates). */
  rates?: ShopRates
  children: React.ReactNode
}) {
  /* Каталог нужен при чтении хранилища: строки, которым больше нечего
     соответствовать, выбрасываются. Когда админка не ответила, каталога у нас
     нет — и чистить нечем: иначе первая же недоступность админки опустошила бы
     корзины всем посетителям. То же — когда каталог неполный: список пришёл, а
     карточку одного товара админка не отдала, и этот товар не снят, а не
     дочитан (аудит E-05). Поэтому строки несчитанных товаров хранятся как
     есть, а остальное чистится по прочитанному списку; список не прочитан —
     не чистится ничего (`purgeAgainst`, lib/catalog-snapshot). */
  const catalog = useCatalog()
  /** Последняя строка хранилища, которую вкладка прочитала или записала. */
  const seen = useRef<string | null>(null)
  const [cart, setCart] = useState<CartLine[]>([])
  const [favorites, setFavorites] = useState<string[]>([])
  /**
   * Когда отмечен товар (мс, пачка 9а5): молодую отметку чистка не трогает —
   * как и молодую строку корзины (`at`, lib/store-sync `young`).
   */
  const [favoritesAt, setFavoritesAt] = useState<Record<string, number>>({})
  const [currency, setCurrency] = useState<Currency>('RUB')
  const [country, setCountryState] = useState('RU')
  /** Регион ещё не подтверждён покупателем — показываем переспрос. */
  const [regionAsked, setRegionAsked] = useState(true)
  const [promo, setPromo] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [addedAt, setAddedAt] = useState(0)

  /* Каталог сменился, пока страница открыта: «Обновить страницу» на
     оформлении (`router.refresh()`) перерисовал макет со свежим снимком.
     Корзина и избранное в памяти сверяются с ним заново (пачка 9а++), тем же
     правилом, что при чтении хранилища (`parseStore`): иначе строка
     несчитанного товара, который за это время сняли, так и оставалась бы в
     корзине и в счётчике шапки, а строка прежнего формата — непереведённой.
     Подстройка в отрисовке, как у страны на оформлении: без эффекта и без
     лишнего кадра. До чтения хранилища сверять нечего — его сверит `load`. */
  const [purgedFor, setPurgedFor] = useState(catalog)
  if (purgedFor !== catalog) {
    setPurgedFor(catalog)
    if (ready) {
      const purge = purgeAgainst(catalog)
      const s = parseStore(JSON.stringify({ cart, favorites, favoritesAt }), {
        currencies: CURRENCIES,
        countries: COUNTRY_CODES,
        known: purge?.products ?? null,
        keep: purge?.keep,
        young: youngFor(catalog.listTtl),
        promo: storedPromo,
      })
      if (s) {
        setCart(s.cart)
        setFavorites(s.favorites)
        setFavoritesAt(s.favoritesAt)
      }
    }
  }

  /* Строка хранилища → память вкладки: при монтировании и при перечитывании.
     `false` — строка не JSON-объект, читать нечего (lib/store-sync, `parseStore`).

     Каталог — свежий: `useEffectEvent` видит последнюю отрисовку, а эффекты,
     которые зовут `load`, от каталога не зависят — хранилище не перечитывается
     заново при каждом его обновлении. На монтировании это тот же каталог, что
     пришёл с первой отрисовкой.

     Поля, которых в строке нет или которые испорчены, получают значения по
     умолчанию, а не остаются прежними: после заказа в хранилище `promo: null`,
     и разморозка из bfcache должна снять промокод вместе с позициями. На
     монтировании это то же самое — память и так в значениях по умолчанию.
     Каждое поле разбирается само по себе: одна битая строка корзины больше не
     стирает корзину, избранное и валюту целиком (аудит E-13). */
  const load = useEffectEvent((raw: string): boolean => {
    /* Строки, которым больше нечего соответствовать, выбрасываются при
       чтении. Ассортимент меняется, а корзина живёт в браузере годами: без
       этой чистки счётчик в шапке продолжал считать снятый с продажи
       артикул, страница корзины показывала «пусто», и убрать его было
       нечем — кнопки «убрать» у невидимой строки нет. Сверять не с чем, пока
       каталог не прочитан целиком: тогда храним как есть.

       Ключ товара сменился вместе с источником каталога: раньше это был
       внутренний id файла витрины (артикул Gold Apple, `glass-…`), теперь
       slug товара в админке. По артикулу варианта старые строки находятся и
       переводятся на slug (`parseStore`); через несколько месяцев таких
       строк в хранилищах не останется. */
    const purge = purgeAgainst(catalog)
    const s = parseStore(raw, {
      currencies: CURRENCIES,
      countries: COUNTRY_CODES,
      known: purge?.products ?? null,
      keep: purge?.keep,
      young: youngFor(catalog.listTtl),
      promo: storedPromo,
    })
    if (!s) return false
    seen.current = raw
    setCart(s.cart)
    setFavorites(s.favorites)
    setFavoritesAt(s.favoritesAt)
    // Валюта не из списка — валюта страны, страны нет — рубли.
    const home = COUNTRIES.find((x) => x.code === s.country)
    setCurrency(s.currency ?? home?.currency ?? 'RUB')
    setCountryState(s.country ?? 'RU')
    setPromo(s.promo)
    setRegionAsked(s.regionAsked)
    return true
  })

  /* Читаем один раз после монтирования: на сервере localStorage нет,
     а расхождение разметки дороже, чем один кадр без корзины.
     Правило react-hooks/set-state-in-effect бьёт по каскадным перерисовкам;
     здесь их нет — React батчит все вызовы внутри эффекта в одну перерисовку,
     а прочитать хранилище раньше монтирования физически невозможно.

     Снятие правила стоит блоком, а не строкой: оно должно накрывать тело
     эффекта, где и стоят вызовы, — строка перед useEffect накрывала только
     сам вызов хука и после обновления правила перестала работать вовсе. */
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORE_KEY)
      // Строка не читается (битый JSON) — как первое посещение: сохранить
      // из неё нечего, а страну лучше угадать и переспросить.
      if (!raw || !load(raw)) {
        // Первое посещение: угадываем страну по языку браузера и по витрине,
        // которая уже открыта. Витрина важнее: с телефоном на английском
        // русской посетительнице подставлялась Испания с евро. Геолокации по
        // IP нет намеренно — она требует внешнего сервиса и врёт при VPN.
        // Догадку всё равно переспрашиваем.
        const guess = pickCountry(
          navigator.language ? navigator.languages.join(',') : null,
          locale,
        )
        const c = COUNTRIES.find((x) => x.code === guess)
        if (c) {
          setCountryState(c.code)
          setCurrency(c.currency)
        }
        setRegionAsked(false)
      }
    } catch {
      // Повреждённое или недоступное хранилище не должно ронять витрину.
    }
    setReady(true)
  }, [])
  /* eslint-enable react-hooks/set-state-in-effect */

  /* Память вкладки отстала от хранилища — перечитываем (lib/store-sync).

     Страница разморожена из bfcache («Назад»): эффекты не перезапускаются, и
     корзина осталась той, что была в миг ухода, — даже если заказ её уже
     забрал. «+» записывал уже заказанное обратно, «Оформить заказ» создавал
     второй заказ (2б1, П-1). Хранилище поменяла другая вкладка — добавленное
     там появляется и здесь, а не затирается следующей записью (A-15).

     Петли записи и чтения нет: прочитанное вкладка помнит (`seen`) и ту же
     строку второй раз не читает, а запись той же строки событие `storage`
     в других вкладках не порождает. */
  const reread = useEffectEvent((event: PageTransitionEvent | StorageEvent) => {
    try {
      const signal: StoreSignal =
        event instanceof StorageEvent
          ? { type: 'storage', key: event.key, local: event.storageArea === localStorage }
          : { type: 'pageshow', persisted: event.persisted }
      const raw = rereadStore(signal, localStorage.getItem(STORE_KEY), seen.current)
      if (raw !== null) load(raw)
    } catch {
      // Хранилище запрещено или повреждено — остаёмся с тем, что в памяти.
    }
  })
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => reread(event)
    const onStorage = (event: StorageEvent) => reread(event)
    window.addEventListener('pageshow', onShow)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener('pageshow', onShow)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  useEffect(() => {
    if (!ready) return
    const raw = JSON.stringify({ cart, favorites, favoritesAt, currency, country, promo, regionAsked })
    try {
      localStorage.setItem(STORE_KEY, raw)
      seen.current = raw
    } catch {
      /* приватный режим — просто не сохраняем */
    }
  }, [cart, favorites, favoritesAt, currency, country, promo, regionAsked, ready])

  const add = useCallback(
    (id: string, variant: string, qty = 1, fallbackName?: string) => {
      // Название — с собой в строку: не прочитается однажды карточка, а
      // строку всё равно есть чем назвать (пачка 9а++). Каталог его не знает —
      // переданное («Вернуть» у такой строки, пачка 9а+++).
      const name = catalog.products.find((p) => p.id === id)?.name[locale] ?? fallbackName
      // Время добавления — для чистки по списку другого языка (пачка 9а5, С-1).
      const at = Date.now()
      setAddedAt((n) => n + 1)
      setCart((c) => {
        const i = c.findIndex((l) => l.id === id && l.variant === variant)
        if (i === -1) return [...c, { id, variant, qty, at, ...(name ? { name } : {}) }]
        const next = [...c]
        next[i] = { ...next[i], qty: Math.min(99, next[i].qty + qty), at, ...(name ? { name } : {}) }
        return next
      })
    },
    [catalog, locale],
  )

  const setQty = useCallback((id: string, variant: string, qty: number) => {
    setCart((c) =>
      qty <= 0
        ? c.filter((l) => !(l.id === id && l.variant === variant))
        : c.map((l) => (l.id === id && l.variant === variant ? { ...l, qty: Math.min(99, qty) } : l)),
    )
  }, [])

  const remove = useCallback((id: string, variant: string) => {
    setCart((c) => c.filter((l) => !(l.id === id && l.variant === variant)))
  }, [])

  /**
   * Оформленный заказ забирает корзину с собой.
   *
   * Вместе с позициями снимается и промокод: он относится к той корзине,
   * которой больше нет, и в следующей оказался бы применён молча — покупатель
   * увидел бы скидку, которой не просил, а сервер бы её не подтвердил.
   *
   * Уходят только отправленные строки (`dropSent`, пачка 9а+): строка,
   * которой в заказе не было (её карточка не прочиталась), остаётся в корзине,
   * а не пропадает вместе с заказом.
   */
  const clear = useCallback((sent?: readonly { id: string; variant: string }[]) => {
    setCart((c) => (sent ? dropSent(c, sent) : []))
    setPromo(null)
  }, [])

  const toggleFavorite = useCallback(
    (id: string) => {
      const on = !favorites.includes(id)
      setFavorites((f) => (f.includes(id) ? f.filter((x) => x !== id) : [...f, id]))
      // Когда отмечен — для чистки по списку другого языка (пачка 9а5, С-1).
      const at = Date.now()
      setFavoritesAt((m) => {
        const next = { ...m }
        if (on) next[id] = at
        else delete next[id]
        return next
      })
    },
    [favorites],
  )

  // Страна тянет за собой валюту: покупателю в Казахстане цена в евро бесполезна.
  const setCountry = useCallback((code: string) => {
    setCountryState(code)
    const c = COUNTRIES.find((x) => x.code === code)
    if (c) setCurrency(c.currency)
  }, [])

  const applyPromo = useCallback((code: string) => {
    setPromo(storedPromo(code))
  }, [])

  const value = useMemo<Store>(
    () => ({
      cart,
      favorites,
      currency,
      country,
      promo,
      add,
      setQty,
      remove,
      clear,
      toggleFavorite,
      setCurrency,
      setCountry,
      regionAsked,
      confirmRegion: (code: string) => {
        setCountry(code)
        setRegionAsked(true)
      },
      applyPromo,
      clearPromo: () => setPromo(null),
      // Цена 0 — в админке её не проставили. Показывать «0 ₽» — врать
      // покупателю, а рамка «— ЦЕНА —» — пометка для заказчика: цены просто
      // нет. Такой товар витрина и не продаёт (`admik-catalog`).
      price: (rub: number) => (rub > 0 ? shownPrice(rub, currency, locale, rates) : ''),
      rates,
      count: cart.reduce((n, l) => n + l.qty, 0),
      addedAt,
      ready,
    }),
    [cart, favorites, currency, country, promo, add, setQty, remove, clear, toggleFavorite, setCountry, applyPromo, locale, ready, addedAt, regionAsked, rates],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore(): Store {
  const v = useContext(Ctx)
  if (!v) throw new Error('useStore вызван вне StoreProvider')
  return v
}
