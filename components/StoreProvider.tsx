'use client'

import { createContext, useCallback, useContext, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { COUNTRIES, type Currency, type Locale, pickCountry, shownPrice } from '@/lib/i18n'
import { useCatalog } from '@/components/CatalogProvider'
import { PRICE_BLANK } from '@/lib/content'
import { STORE_KEY, rereadStore, type StoreSignal } from '@/lib/store-sync'
import { storedPromo } from '@/lib/checkout-pay'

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

export type CartLine = { id: string; variant: string; qty: number }

type Store = {
  cart: CartLine[]
  favorites: string[]
  currency: Currency
  country: string
  /** Применённый промокод — как ввёл покупатель, без пробелов по краям; `null` — нет. */
  promo: string | null
  add: (id: string, variant: string, qty?: number) => void
  setQty: (id: string, variant: string, qty: number) => void
  remove: (id: string, variant: string) => void
  /** Корзина опустошается после оформления заказа. */
  clear: () => void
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
   * знаком «≈» (`shownPrice`): спишут всё равно рубли.
   */
  price: (rub: number) => string
  count: number
  /** Растёт при каждом добавлении. Нужен, чтобы счётчик в шапке отозвался. */
  addedAt: number
  ready: boolean
}

const Ctx = createContext<Store | null>(null)

export function StoreProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  /* Каталог нужен при чтении хранилища: строки, которым больше нечего
     соответствовать, выбрасываются. Когда админка не ответила, каталога у нас
     нет — и чистить нечем: иначе первая же недоступность админки опустошила бы
     корзины всем посетителям. Поэтому `ok` проверяется ниже перед чисткой. */
  const catalog = useCatalog()
  /** Последняя строка хранилища, которую вкладка прочитала или записала. */
  const seen = useRef<string | null>(null)
  const [cart, setCart] = useState<CartLine[]>([])
  const [favorites, setFavorites] = useState<string[]>([])
  const [currency, setCurrency] = useState<Currency>('RUB')
  const [country, setCountryState] = useState('RU')
  /** Регион ещё не подтверждён покупателем — показываем переспрос. */
  const [regionAsked, setRegionAsked] = useState(true)
  const [promo, setPromo] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [addedAt, setAddedAt] = useState(0)

  /* Строка хранилища → память вкладки: при монтировании и при перечитывании.

     Каталог — свежий: `useEffectEvent` видит последнюю отрисовку, а эффекты,
     которые зовут `load`, от каталога не зависят — хранилище не перечитывается
     заново при каждом его обновлении. На монтировании это тот же каталог, что
     пришёл с первой отрисовкой.

     Поля, которых в строке нет, получают значения по умолчанию, а не остаются
     прежними: после заказа в хранилище `promo: null`, и разморозка из bfcache
     должна снять промокод вместе с позициями. На монтировании это то же
     самое — память и так в значениях по умолчанию. */
  const load = useEffectEvent((raw: string) => {
    const s = JSON.parse(raw)
    seen.current = raw
    // Строки, которым больше нечего соответствовать, выбрасываются при
    // чтении. Ассортимент меняется, а корзина живёт в браузере годами: без
    // этой чистки счётчик в шапке продолжал считать снятый с продажи
    // артикул, страница корзины показывала «пусто», и убрать его было
    // нечем — кнопки «убрать» у невидимой строки нет.
    //
    // Сверять не с чем, пока каталог не прочитан: тогда храним как есть.
    const known = catalog.ok ? catalog.products : null

    /* Товар по ключу строки.
       Ключ товара сменился вместе с источником каталога: раньше это был
       внутренний id файла витрины (артикул Gold Apple, `glass-…`), теперь
       slug товара в админке. У корзин и избранного в браузерах покупателей
       лежат старые ключи, и выбросить их значило бы молча опустошить
       корзину всем, кто не успел оформить заказ до выкатки. Артикул при
       этом не менялся — по нему товар и находится. Через несколько месяцев
       поиск по артикулу можно убрать: таких строк в хранилищах не
       останется. */
    const find = (key: string) =>
      known?.find((p) => p.id === key || p.variants.some((v) => v.sku === key))

    setCart(
      Array.isArray(s.cart)
        ? (s.cart as CartLine[]).flatMap((l) => {
            if (known === null) return [l]
            const p = find(l.id) ?? known.find((x) => x.variants.some((v) => v.sku === l.variant))
            if (!p || !p.variants.some((v) => v.sku === l.variant)) return []
            return [{ ...l, id: p.id }]
          })
        : [],
    )
    // То же и с избранным: отметка на исчезнувшем товаре открывается в
    // пустой список и снять её невозможно.
    setFavorites(
      Array.isArray(s.favorites)
        ? (s.favorites as string[]).flatMap((id) => {
            if (known === null) return [id]
            const p = find(id)
            return p ? [p.id] : []
          })
        : [],
    )
    if (typeof s.currency === 'string') setCurrency(s.currency)
    if (typeof s.country === 'string') setCountryState(s.country)
    setPromo(storedPromo(s.promo))
    setRegionAsked(s.regionAsked !== false)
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
      if (!raw) {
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
      if (raw) load(raw)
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
    const raw = JSON.stringify({ cart, favorites, currency, country, promo, regionAsked })
    try {
      localStorage.setItem(STORE_KEY, raw)
      seen.current = raw
    } catch {
      /* приватный режим — просто не сохраняем */
    }
  }, [cart, favorites, currency, country, promo, regionAsked, ready])

  const add = useCallback((id: string, variant: string, qty = 1) => {
    setAddedAt((n) => n + 1)
    setCart((c) => {
      const i = c.findIndex((l) => l.id === id && l.variant === variant)
      if (i === -1) return [...c, { id, variant, qty }]
      const next = [...c]
      next[i] = { ...next[i], qty: Math.min(99, next[i].qty + qty) }
      return next
    })
  }, [])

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
   */
  const clear = useCallback(() => {
    setCart([])
    setPromo(null)
  }, [])

  const toggleFavorite = useCallback((id: string) => {
    setFavorites((f) => (f.includes(id) ? f.filter((x) => x !== id) : [...f, id]))
  }, [])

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
      // Цена 0 означает, что прайса ещё нет. Показывать «0 ₽» — врать
      // покупателю; показываем явную дыру, которую видно и в макете, и в вёрстке.
      price: (rub: number) => (rub > 0 ? shownPrice(rub, currency, locale) : PRICE_BLANK[locale]),
      count: cart.reduce((n, l) => n + l.qty, 0),
      addedAt,
      ready,
    }),
    [cart, favorites, currency, country, promo, add, setQty, remove, clear, toggleFavorite, setCountry, applyPromo, locale, ready, addedAt, regionAsked],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore(): Store {
  const v = useContext(Ctx)
  if (!v) throw new Error('useStore вызван вне StoreProvider')
  return v
}
