/**
 * Отпечаток заказа: отказ отправки снимается, когда покупатель поправил заказ
 * (аудит A-08 Г), а повтор по прежнему ключу с другим заказом не выдаётся за
 * успех молча (A-21 Б).
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { orderFingerprint, renewIdempotencyKey, repeatNote } from './checkout-pay.ts'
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

describe('repeatNote: повтор по прежнему ключу с другим заказом (A-21 Б, пачка 9а+)', () => {
  const first = print()
  const moved = print({ delivery: { ...base.delivery, pvzCode: 'P44-2' } })
  it('ответ потерялся, покупатель сменил пункт, ручка ответила повтором (200) — заказ точно с прежними данными', () => {
    // Сбой связи ключ не меняет: при потерянном ответе новый ключ дал бы второй заказ.
    assert.equal(renewIdempotencyKey(null, null), false)
    assert.equal(repeatNote(200, [first], moved), 'changed')
  })
  it('попытка 1 не дошла, правка, попытка 2 создала заказ (ответ потерян), попытка 3 без правок — «проверьте», а не «не учтены»', () => {
    assert.equal(repeatNote(200, [first, moved], moved), 'check')
  })
  it('прежние попытки — все с другим, хоть и разным — изменения не учтены', () => {
    const third = print({ comment: 'Позвоните' })
    assert.equal(repeatNote(200, [first, moved], third), 'changed')
  })
  it('повтор того же заказа — говорить нечего', () => {
    assert.equal(repeatNote(200, [first], first), null)
    assert.equal(repeatNote(200, [first, first], first), null)
  })
  it('новый заказ (201) — создан с тем, что отправлено сейчас', () => {
    assert.equal(repeatNote(201, [first], moved), null)
  })
  it('первой попытки под ключом не было — сверять не с чем', () => {
    assert.equal(repeatNote(200, [], moved), null)
  })
  for (const lang of LOCALES) {
    it(`${lang}: «изменения не учтены» и «проверьте состав и адрес» — разные тексты`, () => {
      const s = CONTENT[lang].checkout.status
      assert.ok(s.changed.trim())
      assert.ok(s.repeatCheck.trim())
      assert.notEqual(s.changed, s.repeatCheck)
    })
  }
})
