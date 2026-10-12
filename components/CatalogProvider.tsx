'use client'

import { createContext, useContext, useMemo } from 'react'
import { setRuntimeCatalog, type Product } from '@/lib/catalog'

/**
 * Каталог в браузере.
 *
 * Данные приходят из админки на сервере (`lib/admik-catalog.ts`) и спускаются
 * в браузер одним пропсом из макета. Клиентские блоки — сетка каталога, поиск,
 * корзина, избранное, история просмотра, подбор по длине — читают их отсюда
 * хуком `useCatalog()`. Своего каталога у браузера нет и запросов он не делает:
 * иначе первая отрисовка приходила бы без товара, а поисковик видел бы пустую
 * сетку.
 *
 * Провайдер стоит выше `StoreProvider`: корзина и избранное при чтении из
 * localStorage сверяются с каталогом, и каталог должен быть у них на руках.
 *
 * Заодно провайдер наполняет рантайм-массив `PRODUCTS` — см. комментарий в
 * `lib/catalog.ts`. Это нужно одному компоненту оформления заказа, который по
 * условиям работы править нельзя; делается в теле отрисовки, до детей, потому
 * что к моменту их отрисовки массив обязан быть полным — и при SSR тоже.
 */

export type Catalog = {
  products: Product[]
  /**
   * Знаем ли мы состав каталога. `false` — админка не ответила: список пуст не
   * потому, что товара нет, и блоки обязаны сказать это словами.
   */
  ok: boolean
}

const Ctx = createContext<Catalog | null>(null)

export function CatalogProvider({
  products,
  ok,
  children,
}: {
  products: Product[]
  ok: boolean
  children: React.ReactNode
}) {
  setRuntimeCatalog(products)

  const value = useMemo<Catalog>(() => ({ products, ok }), [products, ok])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useCatalog(): Catalog {
  const v = useContext(Ctx)
  if (!v) throw new Error('useCatalog вызван вне CatalogProvider')
  return v
}
