/**
 * Поиск по каталогу: длина и изгиб находятся так, как их называет покупательница
 * (З-3). Подсказка обещала «Название, длина, изгиб», а «изгиб C» не находил
 * ничего: у товаров изгиба нет, а когда он есть, в строке поиска лежала одна
 * буква. Запуск: `pnpm test`.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { matchProduct, searchProducts } from './search.ts'
import { UNSET, type Product } from './catalog.ts'

const lash = (slug: string, length: string, curl: string): Product => ({
  id: slug,
  slug,
  name: { ru: slug, en: slug, ar: slug },
  summary: { ru: '', en: '', ar: '' },
  description: { ru: '', en: '', ar: '' },
  category: 'lashes',
  price: 1290,
  images: [],
  rank: 0,
  variants: [{ sku: slug, length, curl, inStock: true }],
})

const WITH = [lash('one', 'микс 8–14 мм', 'C'), lash('two', 'микс 10–14 мм', 'D')]
const WITHOUT = [lash('one', 'микс 8–14 мм', UNSET), lash('two', 'микс 10–14 мм', UNSET)]
const slugs = (list: Product[]) => list.map((p) => p.slug)

describe('поиск по изгибу', () => {
  it('изгиб есть в данных — «изгиб C» находит товар с ним и не находит с другим', () => {
    assert.deepEqual(slugs(searchProducts(WITH, 'изгиб C', 'ru')), ['one'])
    assert.deepEqual(slugs(searchProducts(WITH, 'изгиб d', 'ru')), ['two'])
  })

  it('русская раскладка: «изгиб с» кириллицей находит тот же товар', () => {
    assert.deepEqual(slugs(searchProducts(WITH, 'изгиб с', 'ru')), ['one'])
    assert.deepEqual(slugs(searchProducts(WITH, 'изгиб д', 'ru')), ['two'])
  })

  it('на английском и арабском — своими словами', () => {
    assert.deepEqual(slugs(searchProducts(WITH, 'C curl', 'en')), ['one'])
    assert.deepEqual(slugs(searchProducts(WITH, 'curl d', 'en')), ['two'])
    assert.deepEqual(slugs(searchProducts(WITH, 'انحناء C', 'ar')), ['one'])
    assert.deepEqual(slugs(searchProducts(WITH, 'التجعيد D', 'ar')), ['two'])
  })

  it('изгиба в данных нет — «изгиб C» ничего не находит, и прочерк не ищется', () => {
    assert.deepEqual(searchProducts(WITHOUT, 'изгиб C', 'ru'), [])
    assert.equal(matchProduct(WITHOUT[0], UNSET, 'ru'), false)
  })

  it('длина находится по-прежнему, в том числе на чужом языке', () => {
    assert.deepEqual(slugs(searchProducts(WITHOUT, '10–14', 'ru')), ['two'])
    assert.deepEqual(slugs(searchProducts(WITHOUT, '10–14 mm', 'en')), ['two'])
  })
})
