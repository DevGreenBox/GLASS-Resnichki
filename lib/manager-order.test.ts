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
  managerInput,
  managerItems,
  managerNotice,
  managerReply,
  parseManagerOrder,
  sentKey,
  sentRecently,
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

describe('managerInput — что форма оформления отправляет в ручку', () => {
  const lines = [
    { slug: 'lashes-007-c', sku: 'TLM-11C', name: 'Ресницы 0.07 C', variant: '11 мм · C', qty: 2 },
    { slug: '', sku: 'X', name: 'Не загрузилось', variant: '', qty: 1 },
  ]
  it('страна из списка — кодом, слова «Другой страны» не уходят; поля без пробелов по краям', () => {
    const body = managerInput({
      country: 'AE',
      countryName: 'Грузия',
      name: '  Fatima ',
      phone: ' +971 50 000 0000 ',
      email: '',
      messenger: '',
      comment: ' Дубай ',
      lines,
    })
    assert.equal(body.country, 'AE')
    assert.equal(body.countryName, undefined)
    assert.equal(body.name, 'Fatima')
    assert.equal(body.phone, '+971 50 000 0000')
    assert.equal(body.email, undefined)
    assert.equal(body.comment, 'Дубай')
    assert.deepEqual(body.items, [{ slug: 'lashes-007-c', variant: '11 мм · C (TLM-11C)', name: 'Ресницы 0.07 C', qty: 2 }])
    assert.equal(parseManagerOrder(body).ok, true)
  })
  it('«Другая страна» — со страной словами; Россия по явному выбору — кодом, как любая страна списка', () => {
    const other = managerInput({ country: 'OTHER', countryName: ' Грузия ', name: 'Нино', messenger: '@nino', lines })
    assert.equal(other.countryName, 'Грузия')
    const parsed = parseManagerOrder(other)
    assert.ok(parsed.ok && parsed.body.country === 'Грузия')
    const ru = managerInput({ country: 'RU', name: 'Анна', email: 'anna@example.com', lines })
    const ok = parseManagerOrder(ru)
    assert.ok(ok.ok && ok.body.country === 'RU')
  })
})

describe('managerNotice — что сказать под кнопкой после отправки', () => {
  const t = MANAGER_ORDER_UI.ru
  it('принято — «заявка принята»; поле — его подпись; без поля — «проверьте поля»', () => {
    assert.equal(managerNotice({ ok: true }, t), t.ok)
    assert.equal(managerNotice({ ok: false, code: 'invalid', field: 'email' }, t), t.bad.email)
    assert.equal(managerNotice({ ok: false, code: 'invalid' }, t), t.fail)
  })
  it('429 — «повторите через …» сроком словами; 501 — «не подключён»; сбой — «не отправилась»', () => {
    assert.equal(managerNotice({ ok: false, code: 'rate', wait: 40 }, t), 'Заявок сейчас слишком много — повторите через 40 с или напишите менеджеру напрямую.')
    assert.equal(managerNotice({ ok: false, code: 'rate', wait: 300 }, t), 'Заявок сейчас слишком много — повторите через 5 мин или напишите менеджеру напрямую.')
    assert.equal(managerNotice({ ok: false, code: 'not-configured' }, t), t.off)
    assert.equal(managerNotice({ ok: false, code: 'upstream' }, t), t.fail)
  })
})

describe('MANAGER_ORDER_UI — явный выбор «через менеджера» в стране с оплатой на сайте', () => {
  for (const lang of LOCALES) {
    it(`${lang}: заявка принята, менеджер предложит оплату и доставку; у выбора — без «оплаты в эту страну нет»`, () => {
      const t = MANAGER_ORDER_UI[lang]
      for (const key of ['chosenTitle', 'chosenLead', 'offer', 'offerButton', 'back', 'okDirect'] as const) {
        assert.ok(t[key].length > 0, key)
      }
      // У России оплата на сайте есть — «в эту страну пока нет» было бы неправдой.
      assert.doesNotMatch(t.chosenLead, /пока нет|not available|غير متاح/)
      assert.doesNotMatch(t.chosenTitle, /\{country\}/)
    })
  }
  it('ru — «Заявка принята» и слова решения владельца', () => {
    assert.match(MANAGER_ORDER_UI.ru.ok, /^Заявка принята/)
    assert.match(MANAGER_ORDER_UI.ru.chosenLead, /предложит способ оплаты и доставки/)
    assert.match(MANAGER_ORDER_UI.ru.offer, /карты российского банка/)
  })
})

describe('«Другая страна» словами — чистим, а не отвергаем (ревью сдачи, М-1)', () => {
  it('точка, запятая, апостроф и скобки — пробелом; подпись «Напишите страну» — только когда букв нет', () => {
    const name = (countryName: string) => {
      const got = parseManagerOrder(input({ country: 'OTHER', countryName }))
      return got.ok ? got.body.country : null
    }
    assert.equal(name('Израиль, Тель-Авив'), 'Израиль Тель-Авив')
    assert.equal(name('Côte d’Ivoire'), 'Côte d Ivoire')
    assert.equal(name('U.S.A.'), 'U S A')
    assert.equal(name('Грузия (Батуми)'), 'Грузия Батуми')
    assert.equal(name('12345'), null)
    assert.equal(name('—'), null)
  })
})

describe('Телефон не по правилу — подпись называет правило, а не «короче десяти цифр» (М-2)', () => {
  for (const lang of LOCALES) {
    it(`${lang}: от 10 до 15 цифр`, () => {
      assert.match(MANAGER_ORDER_UI[lang].bad.phone, /10.*15/)
    })
  }
})

describe('Заявка: таймаут — «не знаем, дошла ли», а не «попробуйте ещё раз» (ревью сдачи, М-6)', () => {
  it('504 ручки — unsure; текст — не отправлять сразу повторно', () => {
    assert.deepEqual(managerReply(504, { error: 'upstream' }), { ok: false, code: 'unsure' })
    for (const lang of LOCALES) {
      const text = managerNotice({ ok: false, code: 'unsure' }, MANAGER_ORDER_UI[lang])
      assert.equal(text, MANAGER_ORDER_UI[lang].unsure)
      assert.doesNotMatch(text, /Попробуйте ещё раз|Try again|حاولي مرة أخرى/)
    }
  })
  it('текст говорит, что делать: не слать сразу, форма цела, контакты ниже; не кончается двоеточием перед чужой ссылкой (ревью, С-1)', () => {
    const want = {
      ru: [/Не отправляйте/, /Форма осталась заполненной/, /по контактам ниже/],
      en: [/don’t resend/, /form stays filled in/, /contacts below/],
      ar: [/لا تعيدي/, /النموذج/, /جهات الاتصال أدناه/],
    } as const
    for (const lang of LOCALES) {
      const text = MANAGER_ORDER_UI[lang].unsure
      for (const re of want[lang]) assert.match(text, re)
      assert.doesNotMatch(text, /:\s*$/)
    }
  })
  it('принятая заявка запоминается по составу корзины и стране: та же корзина после перезагрузки — «уже отправлена»', () => {
    const lines = [
      { slug: 'b', sku: 'B-1', name: 'B', variant: '', qty: 1 },
      { slug: 'a', sku: 'A-2', name: 'A', variant: '11 мм', qty: 2 },
    ]
    const sig = sentKey('AE', lines)
    assert.equal(sig, sentKey('AE', [...lines].reverse()))
    assert.notEqual(sig, sentKey('TR', lines))
    assert.notEqual(sig, sentKey('AE', [{ ...lines[0], qty: 2 }, lines[1]]))
    const now = Date.parse('2026-11-07T10:00:00Z')
    assert.equal(sentRecently(JSON.stringify({ key: sig, at: now - 3_600_000 }), sig, now), true)
    assert.equal(sentRecently(JSON.stringify({ key: sig, at: now - 25 * 3_600_000 }), sig, now), false)
    assert.equal(sentRecently(JSON.stringify({ key: 'другая', at: now }), sig, now), false)
    assert.equal(sentRecently('мусор', sig, now), false)
    assert.equal(sentRecently(null, sig, now), false)
  })
})

describe('Под оплатой: «Нет карты российского банка?» — только там, где других карт нет (ревью сдачи, М-10)', () => {
  for (const lang of LOCALES) {
    it(`${lang}: есть нейтральный вопрос без «российского банка»`, () => {
      assert.doesNotMatch(MANAGER_ORDER_UI[lang].offerOther, /российск|Russian|روسي/)
    })
  }
})

describe('Заявка менеджеру: промокод и язык — менеджеру видно (ревью сдачи, М-3; сквозная проверка, Н-7)', () => {
  const lines = [{ slug: 'dune', sku: 'DUNE-1', name: 'DUNE', variant: '', qty: 1 }]
  const form = { country: 'AE', name: 'Анна', phone: '+971501234567', lines }
  it('применённый промокод уходит в комментарий: без него менеджер не узнает о скидке', () => {
    assert.match(managerInput({ ...form, promo: 'QA150' }).comment ?? '', /Промокод: QA150/)
  })
  it('язык витрины, кроме русского, — чтобы ответить на понятном', () => {
    assert.match(managerInput({ ...form, lang: 'ar' }).comment ?? '', /Язык витрины: арабский/)
    assert.match(managerInput({ ...form, lang: 'en' }).comment ?? '', /Язык витрины: английский/)
    assert.equal(managerInput({ ...form, lang: 'ru' }).comment, undefined)
  })
  it('комментарий покупательницы — первым, служебное — после', () => {
    assert.equal(managerInput({ ...form, comment: 'Дубай', promo: 'X', lang: 'en' }).comment, 'Дубай\n\nПромокод: X\nЯзык витрины: английский')
  })
  it('ничего служебного — комментария нет', () => {
    assert.equal(managerInput(form).comment, undefined)
  })
})

describe('Состав заявки без повтора артикула (ревью сдачи, М-13)', () => {
  it('вариант неизвестен (вместо слов — артикул): один раз, а не «SKU (SKU)»', () => {
    const [item] = managerItems([{ slug: 'dune', sku: 'DUNE-1', name: 'DUNE', variant: 'DUNE-1', qty: 1 }])
    assert.equal(item.variant, 'DUNE-1')
  })
  it('вариант словами — со словами и артикулом', () => {
    const [item] = managerItems([{ slug: 'dune', sku: 'DUNE-1', name: 'DUNE', variant: '11 мм · C', qty: 1 }])
    assert.equal(item.variant, '11 мм · C (DUNE-1)')
  })
})
