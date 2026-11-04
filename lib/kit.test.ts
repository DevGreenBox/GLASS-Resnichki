/**
 * «Собрать набор» на главной (E-17): кладёт в корзину то, чего в ней нет, и
 * не удваивает уже лежащее. Запуск: `pnpm test`.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { kitToAdd } from './kit.ts'

const v = (sku: string, inStock = true) => ({ sku, inStock })
const LASH = { id: 'arrow-look', variants: [v('AL-OUT', false), v('AL-MIX')] }
const GLUE = { id: 'lash-glue', variants: [v('LG-5')] }
const TWEEZERS = { id: 'tweezers-curved', variants: [v('TC-1')] }
const KIT = [LASH, GLUE, TWEEZERS]

describe('kitToAdd: что добавить в корзину', () => {
  it('корзина пуста — все три, первый вариант в наличии', () => {
    assert.deepEqual(kitToAdd(KIT, []), [
      { id: 'arrow-look', sku: 'AL-MIX' },
      { id: 'lash-glue', sku: 'LG-5' },
      { id: 'tweezers-curved', sku: 'TC-1' },
    ])
  })

  it('ресницы уже в корзине (любым вариантом) — вторую штуку не кладём, только клей и пинцет', () => {
    assert.deepEqual(kitToAdd(KIT, [{ id: 'arrow-look', variant: 'AL-OUT', qty: 1 }]), [
      { id: 'lash-glue', sku: 'LG-5' },
      { id: 'tweezers-curved', sku: 'TC-1' },
    ])
  })

  it('всё уже в корзине — добавлять нечего', () => {
    const cart = KIT.map((p) => ({ id: p.id, variant: p.variants[0].sku, qty: 1 }))
    assert.deepEqual(kitToAdd(KIT, cart), [])
  })

  it('товар без варианта в наличии — пропускается', () => {
    const gone = { id: 'gone', variants: [v('G-1', false)] }
    assert.deepEqual(kitToAdd([gone, GLUE], []), [{ id: 'lash-glue', sku: 'LG-5' }])
  })
})
