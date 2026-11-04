/**
 * Оплата на витрине: признак возврата из эквайринга, разбор отказов админки,
 * ручка выдачи ссылки, что писать на «заказ принят» и на странице заказа.
 * Запуск: `pnpm test` (встроенный `node --test`, Node исполняет .ts сам).
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  donePayView,
  newIdempotencyKey,
  orderPayNote,
  orderRefusal,
  payFailure,
  paymentFlag,
  paymentInitRequest,
  retryAfterSeconds,
  waitMinutes,
} from './checkout-pay.ts'

describe('paymentFlag: признак в адресе', () => {
  it('failed — отказ банка, return — вернулся со страницы оплаты, error — ссылка не выдана', () => {
    assert.equal(paymentFlag('failed'), 'failed')
    assert.equal(paymentFlag('return'), 'return')
    assert.equal(paymentFlag('error'), 'error')
  })
  it('нет признака или чужой — решает статус заказа', () => {
    assert.equal(paymentFlag(null), null)
    assert.equal(paymentFlag(undefined), null)
    assert.equal(paymentFlag(''), null)
    assert.equal(paymentFlag('success'), null)
    assert.equal(paymentFlag('FAILED'), null)
  })
})

describe('retryAfterSeconds и waitMinutes: сколько ждать смены способа', () => {
  it('секунды числом', () => {
    assert.equal(retryAfterSeconds('1800'), 1800)
    assert.equal(retryAfterSeconds(' 90 '), 90)
  })
  it('дата HTTP — секунды от «сейчас», с округлением вверх', () => {
    const now = Date.parse('2026-11-04T10:00:00Z')
    assert.equal(retryAfterSeconds('Wed, 04 Nov 2026 10:30:00 GMT', now), 1800)
  })
  it('нет, ноль, прошлое, мусор — срока нет', () => {
    const now = Date.parse('2026-11-04T10:00:00Z')
    assert.equal(retryAfterSeconds(null), null)
    assert.equal(retryAfterSeconds(''), null)
    assert.equal(retryAfterSeconds('0'), null)
    assert.equal(retryAfterSeconds('-5'), null)
    assert.equal(retryAfterSeconds('soon'), null)
    assert.equal(retryAfterSeconds('Wed, 04 Nov 2026 09:00:00 GMT', now), null)
  })
  it('минуты — вверх и не меньше одной', () => {
    assert.equal(waitMinutes(1), 1)
    assert.equal(waitMinutes(60), 1)
    assert.equal(waitMinutes(61), 2)
    assert.equal(waitMinutes(3300), 55)
  })
})

describe('orderRefusal: отказ админки в заказе (422) → код витрины', () => {
  it('итог 0 при онлайн-оплате — по тексту админки и по коду', () => {
    assert.equal(
      orderRefusal({
        code: 'unprocessable',
        message: 'Сумма заказа — 0, оплачивать онлайн нечего. Выберите оплату при получении или свяжитесь с магазином.',
      }),
      'nothing-to-pay',
    )
    assert.equal(orderRefusal({ code: 'nothing_to_pay' }), 'nothing-to-pay')
  })
  it('приём платежей выключен', () => {
    assert.equal(
      orderRefusal({
        code: 'unprocessable',
        message: 'Онлайн-оплата недоступна: приём платежей отключён. Выберите оплату при получении или свяжитесь с магазином.',
      }),
      'payments-off',
    )
    assert.equal(orderRefusal({ code: 'payments_disabled' }), 'payments-off')
  })
  it('доставку не посчитать', () => {
    assert.equal(
      orderRefusal({ code: 'unprocessable', message: 'Не удалось рассчитать стоимость доставки. Попробуйте позже.' }),
      'no-delivery',
    )
    assert.equal(orderRefusal({ code: 'delivery_unavailable' }), 'no-delivery')
  })
  it('промокод — в том числе «сумма меньше минимальной» и «недостаточно единиц»', () => {
    for (const message of [
      'Промокод не найден.',
      'Лимит промокода исчерпан.',
      'Сумма заказа меньше минимальной для этого промокода.',
      'Недостаточно единиц товара для этого промокода — добавьте ещё.',
    ]) {
      assert.equal(orderRefusal({ code: 'unprocessable', message }), 'promo', message)
    }
    assert.equal(orderRefusal({ code: 'invalid_promo' }), 'promo')
  })
  it('позиция недоступна', () => {
    for (const message of [
      'Товар больше недоступен',
      'Выбранный вариант товара недоступен',
      'Товар больше не продаётся',
      'Недостаточно товара на складе',
      'Позиция недоступна',
    ]) {
      assert.equal(orderRefusal({ code: 'unprocessable', message }), 'unavailable', message)
    }
    assert.equal(orderRefusal({ code: 'invalid_item' }), 'unavailable')
  })
  it('незнакомая причина — общий отказ, а не «проверьте промокод»', () => {
    assert.equal(orderRefusal({ code: 'unprocessable', message: 'Что-то новое.' }), 'invalid')
    assert.equal(orderRefusal(undefined), 'invalid')
    assert.equal(orderRefusal({}), 'invalid')
  })
})

describe('paymentInitRequest: куда просить ссылку', () => {
  const base = { orderNumber: 'GLS-1', accessToken: 't', language: 'ru' }
  it('без выбора способа — общая ручка без provider: способ решает админка', () => {
    const req = paymentInitRequest(base)
    assert.equal(req.path, '/payments/init')
    assert.equal('provider' in req.body, false)
    assert.equal(req.body.orderNumber, 'GLS-1')
  })
  it('со способом — та же ручка и provider', () => {
    const req = paymentInitRequest(base, 'prodamus')
    assert.equal(req.path, '/payments/init')
    assert.equal(req.body.provider, 'prodamus')
  })
  it('старой ручки Т-Банка нет ни при каком раскладе', () => {
    for (const p of [undefined, 'tbank', 'prodamus']) {
      assert.notEqual(paymentInitRequest(base, p).path, '/payments/tbank/init')
    }
  })
})

describe('payFailure: отказ выдать ссылку → что сказать у кнопки', () => {
  it('409 busy со сроком — ждать минут, не предлагать другой способ', () => {
    assert.deepEqual(payFailure(409, { error: 'busy', retryAfter: 1800 }, true), { kind: 'busy', minutes: 30 })
  })
  it('busy без срока — «около часа»: 60 минут', () => {
    assert.deepEqual(payFailure(409, { error: 'busy' }, true), { kind: 'busy', minutes: 60 })
  })
  it('прочий 409 — уже оплачен или оплата идёт', () => {
    assert.deepEqual(payFailure(409, { error: 'conflict' }, true), { kind: 'conflict' })
  })
  it('422 — другой способ, только если есть из чего выбрать', () => {
    assert.deepEqual(payFailure(422, { error: 'invalid' }, true), { kind: 'method' })
    assert.deepEqual(payFailure(422, { error: 'invalid' }, false), { kind: 'pay' })
  })
  it('сеть и прочее — общая ошибка', () => {
    assert.deepEqual(payFailure(502, { error: 'upstream' }, true), { kind: 'pay' })
    assert.deepEqual(payFailure(500, null, true), { kind: 'pay' })
  })
})

describe('donePayView: «заказ принят» после оформления и банка', () => {
  const base = { paymentStatus: 'pending', paymentProvider: 'prodamus' as string | null, flag: null, polls: 0, max: 12 }
  it('ссылка не выдана (признак error) — сразу «не удалось открыть», без ожидания банка', () => {
    assert.deepEqual(donePayView({ ...base, flag: 'error' }), { text: 'notOpened', poll: false })
  })
  it('оплату не начинали (способа у заказа нет) — то же, B-04', () => {
    assert.deepEqual(donePayView({ ...base, paymentProvider: null }), { text: 'notOpened', poll: false })
  })
  it('админка без поля paymentProvider — как раньше: ждём банк', () => {
    assert.deepEqual(donePayView({ ...base, paymentProvider: undefined }), { text: 'pending', poll: true })
  })
  it('оплату начинали — ждём подтверждения, потом «банк ещё не прислал»', () => {
    assert.deepEqual(donePayView(base), { text: 'pending', poll: true })
    assert.deepEqual(donePayView({ ...base, polls: 12 }), { text: 'pendingLong', poll: false })
  })
  it('оплачен и отказ банка — итог сразу, признак не важен', () => {
    assert.deepEqual(donePayView({ ...base, paymentStatus: 'paid', flag: 'error' }), { text: 'paid', poll: false })
    assert.deepEqual(donePayView({ ...base, paymentStatus: 'failed' }), { text: 'failed', poll: false })
  })
  it('деньги у банка (authorized) — ждём, даже если ссылка «не выдалась»', () => {
    assert.deepEqual(donePayView({ ...base, paymentStatus: 'authorized', flag: 'error' }), { text: 'pending', poll: true })
  })
})

describe('orderPayNote: страница заказа с кнопкой «Оплатить»', () => {
  it('return (Продамус «Вернуться в магазин») — без тревоги, тем же способом, статус перечитывается', () => {
    assert.deepEqual(orderPayNote({ paymentStatus: 'pending', paymentProvider: 'prodamus', flag: 'return' }), {
      text: 'returned',
      alert: false,
      lock: true,
      poll: true,
    })
  })
  it('failed — тревога и выбор способа', () => {
    assert.deepEqual(orderPayNote({ paymentStatus: 'pending', paymentProvider: 'tbank', flag: 'failed' }), {
      text: 'failed',
      alert: true,
      lock: false,
      poll: false,
    })
  })
  it('отказ по статусу заказа — текст отказа без тревоги', () => {
    assert.deepEqual(orderPayNote({ paymentStatus: 'failed', paymentProvider: 'tbank', flag: null }), {
      text: 'failed',
      alert: false,
      lock: false,
      poll: false,
    })
  })
  it('без признака: оплату начинали — «если уже оплатили…», не начинали — «ждёт оплаты»', () => {
    assert.equal(orderPayNote({ paymentStatus: 'pending', paymentProvider: 'prodamus', flag: null }).text, 'returned')
    assert.equal(orderPayNote({ paymentStatus: 'pending', paymentProvider: null, flag: null }).text, 'unpaid')
    assert.equal(orderPayNote({ paymentStatus: 'pending', paymentProvider: null, flag: null }).lock, false)
  })
  it('return без способа у заказа — закреплять нечего', () => {
    assert.equal(orderPayNote({ paymentStatus: 'pending', paymentProvider: null, flag: 'return' }).lock, false)
  })
})

describe('newIdempotencyKey: ключ заказа в любом браузере', () => {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
  it('есть randomUUID — берём его', () => {
    assert.equal(newIdempotencyKey({ randomUUID: () => 'x-from-crypto', getRandomValues: (a) => a }), 'x-from-crypto')
  })
  it('randomUUID нет (Safari до 15.4, http) — UUID v4 из getRandomValues', () => {
    const key = newIdempotencyKey({
      getRandomValues: <T extends ArrayBufferView | null>(a: T) => {
        if (a instanceof Uint8Array) a.fill(0xab)
        return a
      },
    })
    assert.match(key, uuid)
  })
  it('crypto нет вовсе — всё равно ключ, и ключи разные', () => {
    const a = newIdempotencyKey(null)
    const b = newIdempotencyKey(null)
    assert.match(a, uuid)
    assert.notEqual(a, b)
  })
})
