/**
 * Черновик формы оформления (ревью, мелочь 5): «Вернуться в корзину» из отказа
 * не стирает то, что покупательница уже набрала. Запуск: `pnpm test`.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { clearDraft, readDraft, writeDraft, type CheckoutDraft } from './checkout-draft.ts'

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
