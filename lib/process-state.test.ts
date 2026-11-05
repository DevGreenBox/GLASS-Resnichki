/**
 * Состояние процесса — одно на процесс, а не на копию модуля (пачка 9а7):
 * Turbopack грузит один модуль несколькими копиями (страницы и ручки — разные
 * чанки). Две копии здесь — два импорта с разной строкой запроса: Node держит
 * их отдельными модулями, как две копии в сборке.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

const copyA = (await import(new URL('./process-state.ts?copy=a', import.meta.url).href)) as typeof import('./process-state.ts')
const copyB = (await import(new URL('./process-state.ts?copy=b', import.meta.url).href)) as typeof import('./process-state.ts')
const snapA = (await import(new URL('./catalog-snapshot.ts?copy=a', import.meta.url).href)) as typeof import('./catalog-snapshot.ts')
const snapB = (await import(new URL('./catalog-snapshot.ts?copy=b', import.meta.url).href)) as typeof import('./catalog-snapshot.ts')

describe('processState: одно состояние на процесс', () => {
  it('две копии модуля — разные модули, но одно значение под одним именем', () => {
    assert.notEqual(copyA, copyB)
    const a = copyA.processState('test.shared', () => new Map<string, number>())
    const b = copyB.processState('test.shared', () => new Map<string, number>())
    assert.equal(a, b)
    a.set('x', 1)
    assert.equal(b.get('x'), 1)
  })
  it('разные имена — разные значения; создаётся один раз', () => {
    let made = 0
    const make = () => ({ n: ++made })
    const one = copyA.processState('test.once', make)
    const two = copyB.processState('test.once', make)
    assert.equal(one, two)
    assert.equal(made, 1)
    assert.notEqual(copyA.processState('test.other', make), one)
  })
  it('память чтений каталога: удачный ответ, записанный одной копией (страница), видит другая (ручка)', async () => {
    assert.notEqual(snapA.ReadLog, snapB.ReadLog)
    const fromPages = copyA.processState('test.catalog.reads', () => new snapA.ReadLog())
    const fromRoutes = copyB.processState('test.catalog.reads', () => new snapB.ReadLog())
    fromPages.answer('/products/dune?lang=ru', 1000, { slug: 'dune' }, 1000)
    assert.deepEqual(fromRoutes.young('/products/dune?lang=ru', 2000, 300_000), { data: { slug: 'dune' } })
    // Склейка — тоже одна: запрос, начатый «страницей», ручка ждёт, а не шлёт свой.
    let asked = 0
    let release: (v: { ok: boolean; data?: unknown }) => void = () => {}
    const hang = new Promise<{ ok: boolean; data?: unknown }>((r) => (release = r))
    const ask = async () => {
      asked += 1
      return hang
    }
    const page = snapA.readThrough(fromPages, '/products/tulum?lang=ru', ask)
    const route = snapB.readThrough(fromRoutes, '/products/tulum?lang=ru', ask)
    release({ ok: true, data: { slug: 'tulum' } })
    const [p, r] = await Promise.all([page, route])
    assert.equal(asked, 1)
    assert.equal(p.kind, 'fresh')
    assert.equal(r.kind, 'fresh')
  })
})
