/**
 * Заявка «заказ через менеджера» (пачка 10г, подготовка к Т8 и №5): вместо
 * `mailto:` — `POST /leads` админки с `kind: "manager_order"` (docs/21 §6)
 * через ручку витрины `/api/manager-order` с лимитом по IP. Здесь — разбор
 * формы (те же правила, что у админки), тело заявки, ответ ручки и тексты.
 * Запуск: `pnpm test`.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  MANAGER_ORDER_UI,
  managerItems,
  managerReply,
  parseManagerOrder,
  type ManagerOrderInput,
} from './manager-order.ts'
import { LOCALES } from './i18n.ts'

const input = (o: Partial<ManagerOrderInput> = {}): ManagerOrderInput => ({
  country: 'AE',
  name: 'Fatima',
  phone: '+971 50 000 0000',
  items: [{ slug: 'lashes-007-c', variant: '0.07 C 11 мм', name: 'Ресницы 0.07 C', qty: 3 }],
  ...o,
})

describe('parseManagerOrder — тело заявки для админки', () => {
  it('заявка из ОАЭ: код страны, контакты, состав — как в контракте', () => {
    const got = parseManagerOrder(input({ messenger: '  WhatsApp +971 50 000 0000 ', comment: ' Доставка в Дубай ' }))
    assert.deepEqual(got, {
      ok: true,
      body: {
        kind: 'manager_order',
        country: 'AE',
        name: 'Fatima',
        phone: '+971 50 000 0000',
        messenger: 'WhatsApp +971 50 000 0000',
        comment: 'Доставка в Дубай',
        items: [{ slug: 'lashes-007-c', variant: '0.07 C 11 мм', name: 'Ресницы 0.07 C', qty: 3 }],
      },
    })
  })

  it('«Другая страна» — страна словами покупательницы, без неё заявки нет', () => {
    const got = parseManagerOrder(input({ country: 'OTHER', countryName: ' Грузия ' }))
    assert.equal(got.ok && got.body.country, 'Грузия')
    assert.deepEqual(parseManagerOrder(input({ country: 'OTHER', countryName: ' ' })), { ok: false, field: 'country' })
    assert.deepEqual(parseManagerOrder(input({ country: 'OTHER' })), { ok: false, field: 'country' })
    // Без букв (цифры, знаки) — это не страна.
    assert.deepEqual(parseManagerOrder(input({ country: 'OTHER', countryName: '12345' })), { ok: false, field: 'country' })
    assert.deepEqual(parseManagerOrder(input({ country: 'OTHER', countryName: 'Г'.repeat(57) })), {
      ok: false,
      field: 'country',
    })
  })

  it('страна — только из списка витрины (или «Другая страна»): чужой код не уходит', () => {
    assert.deepEqual(parseManagerOrder(input({ country: 'XX' })), { ok: false, field: 'country' })
    assert.deepEqual(parseManagerOrder(input({ country: '' })), { ok: false, field: 'country' })
    // Строчными — как прописными.
    const got = parseManagerOrder(input({ country: 'tr' }))
    assert.equal(got.ok && got.body.country, 'TR')
  })

  it('хотя бы один способ связи: телефон, почта или мессенджер', () => {
    assert.deepEqual(parseManagerOrder(input({ phone: '' })), { ok: false, field: 'contact' })
    assert.equal(parseManagerOrder(input({ phone: '', email: 'f@example.com' })).ok, true)
    assert.equal(parseManagerOrder(input({ phone: '', messenger: '@fatima' })).ok, true)
  })

  it('что указано — проверено: телефон от 10 цифр, почта — как у админки (латиницей)', () => {
    assert.deepEqual(parseManagerOrder(input({ phone: '123' })), { ok: false, field: 'phone' })
    assert.deepEqual(parseManagerOrder(input({ email: 'имя@почта.рф' })), { ok: false, field: 'email' })
    assert.deepEqual(parseManagerOrder(input({ name: ' ' })), { ok: false, field: 'name' })
    assert.deepEqual(parseManagerOrder(input({ name: 'x'.repeat(201) })), { ok: false, field: 'name' })
  })

  it('пустые необязательные поля в тело не уходят; длинные — обрезаются по схеме админки', () => {
    const got = parseManagerOrder(input({ email: ' ', messenger: '', comment: 'к'.repeat(6000) }))
    assert.ok(got.ok)
    assert.equal('email' in got.body, false)
    assert.equal('messenger' in got.body, false)
    assert.equal(got.body.comment?.length, 5000)
  })

  it('состав: 1–100 позиций, количество — целое от 1 до 1000, вариант необязателен', () => {
    assert.deepEqual(parseManagerOrder(input({ items: [] })), { ok: false, field: 'items' })
    assert.deepEqual(parseManagerOrder(input({ items: [{ slug: 'a', name: 'A', qty: 0 }] })), { ok: false, field: 'items' })
    assert.deepEqual(parseManagerOrder(input({ items: [{ slug: 'a', name: 'A', qty: 1.5 }] })), { ok: false, field: 'items' })
    assert.deepEqual(parseManagerOrder(input({ items: [{ slug: '', name: 'A', qty: 1 }] })), { ok: false, field: 'items' })
    const many = Array.from({ length: 101 }, (_, i) => ({ slug: `s${i}`, name: `N${i}`, qty: 1 }))
    assert.deepEqual(parseManagerOrder(input({ items: many })), { ok: false, field: 'items' })
    const got = parseManagerOrder(input({ items: [{ slug: 'glue-pro', name: 'Клей Pro', qty: 1000 }] }))
    assert.deepEqual(got.ok && got.body.items, [{ slug: 'glue-pro', variant: null, name: 'Клей Pro', qty: 1000 }])
  })

  it('мусор вместо формы — отказ, а не исключение', () => {
    for (const raw of [null, undefined, 'x', 42, [], { items: 'x' }]) {
      const got = parseManagerOrder(raw)
      assert.equal(got.ok, false)
    }
  })
})

describe('managerItems — строки корзины → состав заявки', () => {
  it('название, вариант с артикулом, количество; строки без slug — мимо', () => {
    assert.deepEqual(
      managerItems([
        { slug: 'lash', sku: 'TLM-11C', name: 'Ресницы', variant: '11 мм · C', qty: 2 },
        { slug: 'glue', sku: 'GLUE', name: 'Клей', variant: '', qty: 1 },
        { slug: '', sku: 'X', name: 'X', variant: '', qty: 1 },
      ]),
      [
        { slug: 'lash', variant: '11 мм · C (TLM-11C)', name: 'Ресницы', qty: 2 },
        { slug: 'glue', variant: 'GLUE', name: 'Клей', qty: 1 },
      ],
    )
  })
})

describe('managerReply — ответ ручки витрины браузеру', () => {
  it('принято — ok; 429 — через сколько; 422 и 400 — «проверьте»; прочее — «не дошло»', () => {
    assert.deepEqual(managerReply(200, { ok: true }), { ok: true })
    assert.deepEqual(managerReply(429, { error: 'rate', retryAfter: 120 }), { ok: false, code: 'rate', wait: 120 })
    assert.deepEqual(managerReply(429, null), { ok: false, code: 'rate', wait: 60 })
    assert.deepEqual(managerReply(400, { error: 'invalid', field: 'email' }), { ok: false, code: 'invalid', field: 'email' })
    assert.deepEqual(managerReply(422, { error: 'invalid' }), { ok: false, code: 'invalid' })
    assert.deepEqual(managerReply(501, { error: 'not-configured' }), { ok: false, code: 'not-configured' })
    assert.deepEqual(managerReply(502, { error: 'upstream' }), { ok: false, code: 'upstream' })
    assert.deepEqual(managerReply(0, null), { ok: false, code: 'upstream' })
    // Поле не из списка — не подсвечиваем ничего.
    assert.deepEqual(managerReply(400, { error: 'invalid', field: 'evil' }), { ok: false, code: 'invalid' })
  })
})

describe('MANAGER_ORDER_UI — честный текст (решение владельца 05.11)', () => {
  for (const lang of LOCALES) {
    it(`${lang}: менеджер свяжется и предложит способ оплаты и доставки; оплаты на сайте не обещаем`, () => {
      const t = MANAGER_ORDER_UI[lang]
      assert.match(t.title, /\{country\}/)
      assert.match(t.rate, /\{wait\}/)
      for (const text of [t.lead, t.ok]) assert.doesNotMatch(text, /оплатить на сайте|pay online|الدفع عبر الموقع/i)
    })
  }
  it('ru — слова решения владельца', () => {
    assert.match(MANAGER_ORDER_UI.ru.lead, /свяжется/)
    assert.match(MANAGER_ORDER_UI.ru.lead, /предложит способ оплаты и доставки/)
  })
})
