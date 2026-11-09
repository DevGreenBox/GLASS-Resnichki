/**
 * Черновик формы оформления (ревью, мелочь 5): «Вернуться в корзину» из отказа
 * не стирает то, что покупательница уже набрала. Запуск: `pnpm test`.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { clearDraft, readDraft, writeDraft, type CheckoutDraft, clearOrderKey, orderKeyBind, readOrderKey, writeOrderKey } from './checkout-draft.ts'

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  }
}

const draft: CheckoutDraft = {
  name: 'Анна',
  email: 'a@b.ru',
  phone: '+7 900 000-00-00',
  address: 'ул. Мира, 1',
  comment: 'Позвонить заранее',
  method: 'pvz',
  place: { country: 'RU', input: 'Москва', city: { name: 'Москва', code: 44 }, pvzCode: 'MSK2' },
}

describe('черновик оформления', () => {
  it('записали и прочитали то же самое', () => {
    const store = memory()
    writeDraft(store, draft)
    assert.deepEqual(readDraft(store), draft)
  })

  it('заказ оформлен — черновика нет', () => {
    const store = memory()
    writeDraft(store, draft)
    clearDraft(store)
    assert.equal(readDraft(store), null)
  })

  it('форма пуста — хранить нечего: выбранная страна без полей черновиком не считается', () => {
    const store = memory()
    writeDraft(store, draft)
    writeDraft(store, {
      name: '',
      email: '',
      phone: '',
      address: '',
      comment: '',
      method: 'courier',
      place: { country: 'RU', input: '', city: { name: '', code: null }, pvzCode: '' },
    })
    assert.equal(store.data.size, 0)
  })

  it('хранилище запрещено или недоступно — форма работает без черновика', () => {
    const broken = {
      getItem: () => {
        throw new Error('нельзя')
      },
      setItem: () => {
        throw new Error('нельзя')
      },
      removeItem: () => {
        throw new Error('нельзя')
      },
    }
    assert.equal(readDraft(broken), null)
    assert.doesNotThrow(() => writeDraft(broken, draft))
    assert.doesNotThrow(() => clearDraft(broken))
    assert.equal(readDraft(null), null)
    assert.doesNotThrow(() => writeDraft(null, draft))
    assert.doesNotThrow(() => clearDraft(null))
  })

  it('мусор в хранилище — черновика нет', () => {
    for (const raw of ['не json', 'null', '[]', '{"name":1}']) {
      assert.equal(readDraft(memory({ 'glass.checkout.draft': raw })), null, raw)
    }
  })

  it('чужие значения полей отбрасываются: способ доставки и место проверяются', () => {
    const raw = JSON.stringify({ ...draft, method: 'drone', place: { country: 'RU', input: 1 } })
    const got = readDraft(memory({ 'glass.checkout.draft': raw }))
    assert.equal(got?.name, 'Анна')
    assert.equal(got?.method, 'courier')
    assert.equal(got?.place, null)
  })

  it('длинный текст обрезается: сто тысяч знаков не вернутся в форму', () => {
    const raw = JSON.stringify({ ...draft, comment: 'я'.repeat(100_000) })
    assert.equal(readDraft(memory({ 'glass.checkout.draft': raw }))?.comment.length, 2000)
  })
})

describe('Ключ заказа переживает перезагрузку (финальный обход, С-1)', () => {
  const memory = () => {
    const m = new Map<string, string>()
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
  }
  const items = [{ slug: 'a', sku: 'A-1', qty: 2 }]
  const bind = orderKeyBind(items)

  it('тот же состав: тот же ключ и прежние попытки', () => {
    const s = memory()
    writeOrderKey(s, { key: 'K1', bind, prints: ['p1'] })
    assert.deepEqual(readOrderKey(s, orderKeyBind([{ slug: 'a', sku: 'A-1', qty: 2 }])), { key: 'K1', bind, prints: ['p1'] })
  })
  it('состав другой: ключа нет, выйдет новый заказ, а не старый', () => {
    const s = memory()
    writeOrderKey(s, { key: 'K1', bind, prints: [] })
    assert.equal(readOrderKey(s, orderKeyBind([{ slug: 'a', sku: 'A-1', qty: 3 }])), null)
    assert.equal(readOrderKey(s, orderKeyBind([{ slug: 'a', sku: 'A-2', qty: 2 }])), null)
    assert.equal(readOrderKey(s, orderKeyBind([])), null)
  })
  it('заказ подтверждён: ключ стёрт', () => {
    const s = memory()
    writeOrderKey(s, { key: 'K1', bind, prints: [] })
    clearOrderKey(s)
    assert.equal(readOrderKey(s, bind), null)
  })
  it('мусор в хранилище и запрет хранилища не мешают оформлению', () => {
    const s = memory()
    for (const raw of ['{', 'null', '[]', '{"key":1}', '{"key":"","bind":"x","prints":[]}']) {
      s.setItem('glass.checkout.key', raw)
      assert.equal(readOrderKey(s, bind), null, raw)
    }
    s.setItem('glass.checkout.key', JSON.stringify({ key: 'K1', bind, prints: 'x' }))
    assert.deepEqual(readOrderKey(s, bind), { key: 'K1', bind, prints: [] })
    const denied = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') }, removeItem: () => { throw new Error('denied') } }
    assert.equal(readOrderKey(denied, bind), null)
    assert.doesNotThrow(() => writeOrderKey(denied, { key: 'K1', bind, prints: [] }))
    assert.doesNotThrow(() => clearOrderKey(denied))
    assert.equal(readOrderKey(null, bind), null)
  })
})
