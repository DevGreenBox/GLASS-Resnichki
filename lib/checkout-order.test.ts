/**
 * Отпечаток заказа: отказ отправки снимается, когда покупатель поправил заказ
 * (аудит A-08 Г), а повтор по прежнему ключу с другим заказом не выдаётся за
 * успех молча (A-21 Б).
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { orderFingerprint, renewIdempotencyKey, repeatChanged } from './checkout-pay.ts'
import { CONTENT } from './content.ts'
import { LOCALES } from './i18n.ts'

const base = {
  items: [{ slug: 'dune', sku: 'DUNE-1', qty: 1 }],
  customer: { name: 'Анна', email: 'anna@example.com', phone: '+7 900 000-00-00' },
  delivery: { type: 'pvz' as const, city: 'Москва', cityCode: 44, pvzCode: 'P44-1' },
  promoCode: '',
  comment: '',
  country: 'RU',
}
const print = (patch: Partial<typeof base> = {}) => orderFingerprint({ ...base, ...patch })

describe('orderFingerprint: что считается другим заказом', () => {
  it('тот же заказ — тот же отпечаток, пробелы по краям не в счёт (их обрежет ручка)', () => {
    assert.equal(print(), print())
    assert.equal(print({ customer: { ...base.customer, name: ' Анна ' } }), print())
    assert.equal(print({ comment: '  ' }), print())
  })
  it('позиции, количество, контакты, пункт, город, адрес, промокод, комментарий, страна — другой заказ', () => {
    const changed = [
      print({ items: [{ slug: 'dune', sku: 'DUNE-1', qty: 2 }] }),
      print({ items: [...base.items, { slug: 'tulum', sku: 'TLM-11C', qty: 1 }] }),
      print({ customer: { ...base.customer, email: 'anna2@example.com' } }),
      print({ customer: { ...base.customer, phone: '+7 900 000-00-01' } }),
      print({ delivery: { ...base.delivery, pvzCode: 'P44-2' } }),
      print({ delivery: { ...base.delivery, city: 'Краснодар', cityCode: 435 } }),
      orderFingerprint({ ...base, delivery: { type: 'courier', city: 'Москва', cityCode: 44, address: 'Ленина, 1' } }),
      orderFingerprint({ ...base, delivery: { type: 'courier', city: 'Москва', cityCode: 44, address: 'Ленина, 2' } }),
      orderFingerprint({ ...base, delivery: null }),
      print({ promoCode: 'QA150' }),
      print({ comment: 'Позвоните заранее' }),
      print({ country: 'KZ' }),
    ]
    for (const p of changed) assert.notEqual(p, print())
    assert.equal(new Set(changed).size, changed.length)
  })
})

describe('repeatChanged: повтор по прежнему ключу с другим заказом (A-21 Б)', () => {
  const first = print()
  const moved = print({ delivery: { ...base.delivery, pvzCode: 'P44-2' } })
  it('ответ потерялся, покупатель сменил пункт, ручка ответила повтором (200) — заказ с прежними данными', () => {
    // Сбой связи ключ не меняет: при потерянном ответе новый ключ дал бы второй заказ.
    assert.equal(renewIdempotencyKey(null, null), false)
    assert.equal(repeatChanged(200, first, moved), true)
  })
  it('повтор того же заказа — говорить нечего', () => {
    assert.equal(repeatChanged(200, first, first), false)
  })
  it('новый заказ (201) — создан с тем, что отправлено сейчас: первая попытка до админки не дошла', () => {
    assert.equal(repeatChanged(201, first, moved), false)
  })
  it('первой попытки под ключом не было — сверять не с чем', () => {
    assert.equal(repeatChanged(200, null, moved), false)
  })
  for (const lang of LOCALES) {
    it(`${lang}: на странице заказа сказано, что изменения не учтены`, () => {
      assert.ok(CONTENT[lang].checkout.status.changed.trim())
    })
  }
})
