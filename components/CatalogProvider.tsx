'use client'

import { createContext, useContext, useMemo } from 'react'
import type { Product } from '@/lib/catalog'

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
 * Каталог у каждого языка свой (админка переводит названия), поэтому живёт он
 * только здесь, в контексте отрисовки. Модульного массива, общего для всех
 * запросов сервера, больше нет: оформление читало его, а каждая отрисовка
 * перезаписывала его каталогом своего языка (аудит E-16).
 */

export type Catalog = {
  products: Product[]
  /**
   * Знаем ли мы состав каталога. `false` — админка не ответила: список пуст не
   * потому, что товара нет, и блоки обязаны сказать это словами.
   */
  ok: boolean
  /**
   * Снимок полный: ни одна карточка не пропала из-за сбоя админки (аудит
   * E-05). Неполный — товара, которого в нём нет, могли просто не дочитать:
   * корзина и избранное по нему не чистятся, а строки, которым нечего
   * показать, — «не загрузились», а не «сняты».
   */
  complete: boolean
  /**
   * Slug-и несчитанных карточек; `null` — не прочитан сам список (пачка 9а+).
   * Строки корзины и избранного с этими slug-ами хранятся как есть, остальные
   * сверяются с прочитанным (lib/catalog-snapshot, `purgeAgainst`).
   */
  unread: string[] | null
  /**
   * Срок кэша списка товаров на сервере, в секундах (пачка 9а5, С-1): строку
   * корзины и отметку моложе него хранилище не чистит — список этого языка
   * мог ещё не узнать новинку, положенную со страницы другого языка.
   */
  listTtl: number
}

const Ctx = createContext<Catalog | null>(null)

export function CatalogProvider({
  products,
  ok,
  complete,
  unread,
  listTtl,
  children,
}: {
  products: Product[]
  ok: boolean
  complete: boolean
  unread: string[] | null
  listTtl: number
  children: React.ReactNode
}) {
  const value = useMemo<Catalog>(
    () => ({ products, ok, complete, unread, listTtl }),
    [products, ok, complete, unread, listTtl],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useCatalog(): Catalog {
  const v = useContext(Ctx)
  if (!v) throw new Error('useCatalog вызван вне CatalogProvider')
  return v
}
