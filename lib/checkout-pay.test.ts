/**
 * Оплата на витрине: признак возврата из эквайринга, разбор отказов админки,
 * ручка выдачи ссылки, что писать на «заказ принят» и на странице заказа.
 * Запуск: `pnpm test` (встроенный `node --test`, Node исполняет .ts сам).
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  payHelpOpen,
  noticeHelp,
  RETRY_AFTER_MAX,
  FAST_POLLS,
  SLOW_POLL_MS,
  SLOW_POLLS,
  cancelKind,
  donePayView,
  newIdempotencyKey,
  orderPayNote,
  orderPaymentMethod,
  orderRefusal,
  payFailure,
  payLock,
  payStartProvider,
  payTextShown,
  paymentCell,
  paymentFlag,
  paymentCountry,
  paymentInitRequest,
  paymentUrl,
  pickProvider,
  pollStep,
  promoSwap,
  providersFor,
  cartQuotePause,
  CART_QUOTE_PAUSE_MS,
  CART_STOCK_PAUSE_MS,
  quoteBlock,
  readRefusal,
  refusalSlugs,
  renewIdempotencyKey,
  reorderLines,
  retryAfterSeconds,
  shopContacts,
  statusText,
  waitMinutes,
} from './checkout-pay.ts'
import { DELIVERY_STATUSES, ORDER_STATUSES, PAYMENT_STATUSES } from './checkout.ts'
import { CONTENT } from './content.ts'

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
  it('срок дольше суток — сутки: мусор админки не обещает покупателю «через месяц»', () => {
    const now = Date.parse('2026-11-04T10:00:00Z')
    assert.equal(RETRY_AFTER_MAX, 86_400)
    assert.equal(retryAfterSeconds('86400'), 86_400)
    assert.equal(retryAfterSeconds('999999999'), 86_400)
    assert.equal(retryAfterSeconds('Fri, 04 Dec 2026 10:00:00 GMT', now), 86_400)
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
  it('машинная причина админки (reason, с 04.11) — главнее текста', () => {
    const cases = [
      ['out_of_stock', 'no-stock'],
      ['invalid_item', 'unavailable'],
      ['invalid_promo', 'promo'],
      ['delivery_unavailable', 'no-delivery'],
      ['payments_disabled', 'payments-off'],
      ['nothing_to_pay', 'nothing-to-pay'],
    ] as const
    for (const [reason, code] of cases) {
      // Текст нарочно про другое: решает `reason`, а не слова.
      assert.equal(orderRefusal({ code: 'unprocessable', message: 'Промокод не найден.', reason }), code, reason)
    }
  })
  it('незнакомая причина — по тексту, как у старой админки', () => {
    assert.equal(orderRefusal({ code: 'unprocessable', message: 'Лимит промокода исчерпан.', reason: 'new_reason' }), 'promo')
    assert.equal(orderRefusal({ code: 'unprocessable', message: 'Что-то новое.', reason: 'new_reason' }), 'invalid')
  })
})

describe('readRefusal: тело отказа админки → причина, позиции, причина промокода', () => {
  it('всё, что прислала админка, — по полям', () => {
    assert.deepEqual(
      readRefusal({
        code: 'conflict',
        message: 'Недостаточно остатка: TLM-11C.',
        reason: 'out_of_stock',
        issues: [{ index: 1, code: 'out_of_stock' }],
      }),
      {
        code: 'conflict',
        message: 'Недостаточно остатка: TLM-11C.',
        reason: 'out_of_stock',
        issues: [{ index: 1, code: 'out_of_stock' }],
      },
    )
    assert.deepEqual(readRefusal({ code: 'unprocessable', reason: 'invalid_promo', promoReason: 'expired' }), {
      code: 'unprocessable',
      reason: 'invalid_promo',
      promoReason: 'expired',
    })
  })
  it('старая админка — только код и текст', () => {
    assert.deepEqual(readRefusal({ code: 'unprocessable', message: 'Товар больше не продаётся' }), {
      code: 'unprocessable',
      message: 'Товар больше не продаётся',
    })
  })
  it('мусор отбрасывается: позиция без номера, чужая причина промокода, не объект', () => {
    assert.deepEqual(
      readRefusal({
        code: 'unprocessable',
        reason: 'invalid_item',
        issues: [{ index: -1, code: 'inactive' }, { index: 'x' }, null, { index: 2, code: 'inactive' }, { index: 1.5, code: 'x' }],
        promoReason: '<b>',
      }),
      { code: 'unprocessable', reason: 'invalid_item', issues: [{ index: 2, code: 'inactive' }] },
    )
    assert.deepEqual(readRefusal(null), {})
    assert.deepEqual(readRefusal('Ошибка'), {})
  })
  it('все причины промокода из контракта docs/21 §2 — понимаем', () => {
    for (const promoReason of [
      'not_found',
      'inactive',
      'not_started',
      'expired',
      'below_min_total',
      'below_min_qty',
      'usage_limit_reached',
      'per_customer_limit_reached',
      'invalid_kind',
    ]) {
      assert.equal(readRefusal({ reason: 'invalid_promo', promoReason }).promoReason, promoReason)
    }
  })
})

describe('refusalSlugs: номер позиции в отказе → товар корзины', () => {
  const items = [
    { slug: 'lash-a', sku: 'A-11C' },
    { slug: 'lash-b', sku: 'B-12D' },
    { slug: 'lash-a', sku: 'A-12D' },
  ]
  it('index — номер в items запроса, с нуля', () => {
    assert.deepEqual(refusalSlugs({ issues: [{ index: 1, code: 'out_of_stock' }] }, items), ['lash-b'])
  })
  it('один товар двумя вариантами — назван один раз', () => {
    assert.deepEqual(
      refusalSlugs({ issues: [{ index: 0, code: 'inactive' }, { index: 2, code: 'inactive' }] }, items),
      ['lash-a'],
    )
  })
  it('номер вне корзины или позиций нет — некого назвать', () => {
    assert.deepEqual(refusalSlugs({ issues: [{ index: 3, code: 'out_of_stock' }] }, items), [])
    assert.deepEqual(refusalSlugs({}, items), [])
    assert.deepEqual(refusalSlugs(undefined, items), [])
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
  it('страна покупателя уходит полем country — с выбором способа и без', () => {
    assert.equal(paymentInitRequest(base, 'tbank', 'RU').body.country, 'RU')
    assert.equal(paymentInitRequest(base, undefined, 'BY').body.country, 'BY')
    assert.equal('provider' in paymentInitRequest(base, undefined, 'BY').body, false)
  })
  it('страны нет — поля нет: админка возьмёт правило «остальных стран»', () => {
    assert.equal('country' in paymentInitRequest(base, 'prodamus').body, false)
    assert.equal('country' in paymentInitRequest(base, 'prodamus', undefined).body, false)
  })
  it('вариант оплаты (пачка 11) уходит полем option, и провайдера тогда решает админка', () => {
    const req = paymentInitRequest(base, 'prodamus', 'KZ', 'card_usd')
    assert.equal(req.path, '/payments/init')
    assert.equal(req.body.option, 'card_usd')
    assert.equal(req.body.country, 'KZ')
    assert.equal('provider' in req.body, false)
    assert.equal('option' in paymentInitRequest(base, 'prodamus', 'KZ').body, false)
  })
})

describe('paymentCountry: страна покупателя для списка способов и выдачи ссылки', () => {
  it('код ISO из двух букв — прописными', () => {
    assert.equal(paymentCountry('RU'), 'RU')
    assert.equal(paymentCountry('by'), 'BY')
    assert.equal(paymentCountry(' kz '), 'KZ')
  })
  it('не код страны — страны нет: админка ответила бы 400', () => {
    for (const v of ['', 'RUS', 'R', 'R1', '__proto__', 'constructor', null, undefined, 7, { code: 'RU' }]) {
      assert.equal(paymentCountry(v), undefined)
    }
  })
})

describe('providersFor: список способов и страна для оплаты — одной парой', () => {
  const ru = { providers: ['tbank'], default: 'tbank' }
  const by = { providers: [], default: null, none: true as const }
  const rest = { providers: ['prodamus'], default: 'prodamus' }
  const all = { byCountry: { RU: ru, BY: by }, rest }
  it('страна со своим списком — её список и она же в выдачу ссылки', () => {
    assert.deepEqual(providersFor(all, 'RU'), { providers: ru, country: 'RU' })
    assert.deepEqual(providersFor(all, 'ru'), { providers: ru, country: 'RU' })
  })
  it('пустой список страны — он и есть ответ, а не правило «остальных»', () => {
    assert.deepEqual(providersFor(all, 'BY'), { providers: by, country: 'BY' })
  })
  it('страны нет или для неё нет списка — правило «остальных стран», и страна не уходит', () => {
    assert.deepEqual(providersFor(all, null), { providers: rest })
    assert.deepEqual(providersFor(all, undefined), { providers: rest })
    assert.deepEqual(providersFor(all, 'ES'), { providers: rest })
    assert.deepEqual(providersFor(all, 'constructor'), { providers: rest })
    assert.deepEqual(providersFor(all, 'toString'), { providers: rest })
  })
})

describe('pickProvider: отмеченный способ после смены страны', () => {
  const two = { providers: ['tbank', 'prodamus'], default: 'tbank' }
  it('выбранный есть в списке страны — остаётся', () => {
    assert.equal(pickProvider(two, 'prodamus'), 'prodamus')
  })
  it('выбранного у страны нет — способ страны по умолчанию', () => {
    assert.equal(pickProvider({ providers: ['prodamus'], default: 'prodamus' }, 'tbank'), 'prodamus')
    assert.equal(pickProvider(two, ''), 'tbank')
  })
  it('способ по умолчанию не из списка — первый', () => {
    assert.equal(pickProvider({ providers: ['prodamus', 'tbank'], default: 'ozon' }, 'ozon'), 'prodamus')
  })
  it('список пуст — отмечать нечего', () => {
    assert.equal(pickProvider({ providers: [], default: null, none: true }, 'tbank'), '')
    assert.equal(pickProvider({ providers: [], default: null }, ''), '')
  })
})

describe('payFailure: отказ выдать ссылку → что сказать у кнопки', () => {
  it('409 busy со сроком — ждать минут, не предлагать другой способ', () => {
    assert.deepEqual(payFailure(409, { error: 'busy', retryAfter: 1800 }, true), { kind: 'busy', minutes: 30, seconds: 1800 })
  })
  it('busy без срока — «около часа»: 60 минут', () => {
    assert.deepEqual(payFailure(409, { error: 'busy' }, true), { kind: 'busy', minutes: 60, seconds: 3600 })
  })
  it('busy со сроком больше суток — не дольше суток', () => {
    assert.deepEqual(payFailure(409, { error: 'busy', retryAfter: 10 ** 9 }, true), { kind: 'busy', minutes: 1440, seconds: 86400 })
  })
  it('прочий 409 — уже оплачен или оплата идёт', () => {
    assert.deepEqual(payFailure(409, { error: 'conflict' }, true), { kind: 'conflict' })
  })
  it('409 без срока, когда способ закреплён (оплату начинали), — «оплата уже идёт», а не общий конфликт', () => {
    assert.deepEqual(payFailure(409, { error: 'conflict' }, false, true), { kind: 'progress' })
    assert.deepEqual(payFailure(409, null, false, true), { kind: 'progress' })
  })
  it('409 без срока по заказу с Продамусом — оплата проверяется магазином, а не «через минуту»', () => {
    assert.deepEqual(payFailure(409, { error: 'conflict' }, false, true, 'prodamus'), { kind: 'review' })
    assert.deepEqual(payFailure(409, { error: 'conflict' }, true, false, 'prodamus'), { kind: 'review' })
  })
  it('409 без срока по Т-Банку — по-прежнему «оплата уже идёт» (3-D Secure)', () => {
    assert.deepEqual(payFailure(409, { error: 'conflict' }, false, true, 'tbank'), { kind: 'progress' })
  })
  it('409 со сроком по Продамусу — busy: ссылка жива, и срок известен', () => {
    assert.deepEqual(payFailure(409, { error: 'busy', retryAfter: 1800 }, true, true, 'prodamus'), {
      kind: 'busy',
      minutes: 30,
      seconds: 1800,
    })
  })
  it('busy важнее закрепления: срок всё равно называем', () => {
    assert.deepEqual(payFailure(409, { error: 'busy', retryAfter: 600 }, false, true), { kind: 'busy', minutes: 10, seconds: 600 })
  })
  it('422 — другой способ, только если есть из чего выбрать', () => {
    assert.deepEqual(payFailure(422, { error: 'invalid' }, true), { kind: 'method' })
    assert.deepEqual(payFailure(422, { error: 'invalid' }, false), { kind: 'pay' })
  })
  it('вариант оплаты недоступен (пачка 11) — «выберите другой вариант», есть выбор или нет', () => {
    assert.deepEqual(payFailure(422, { error: 'option' }, true), { kind: 'option' })
    assert.deepEqual(payFailure(422, { error: 'option' }, false), { kind: 'option' })
  })
  it('сеть и прочее — общая ошибка', () => {
    assert.deepEqual(payFailure(502, { error: 'upstream' }, true), { kind: 'pay' })
    assert.deepEqual(payFailure(500, null, true), { kind: 'pay' })
  })
})

describe('donePayView: «заказ принят» после оформления и банка', () => {
  const base = {
    paymentStatus: 'pending',
    paymentProvider: 'prodamus' as string | null | undefined,
    flag: null,
    stage: 'fast' as const,
  }
  it('ссылка не выдана (признак error от ручки заказа) — «не удалось открыть», без ожидания банка', () => {
    assert.deepEqual(donePayView({ ...base, paymentProvider: null, flag: 'error' }), {
      text: 'notOpened',
      poll: false,
      lock: false,
    })
  })
  it('оплату ещё не начинали (способа у заказа нет) — спокойное «ждёт оплаты», не тревога', () => {
    assert.deepEqual(donePayView({ ...base, paymentProvider: null }), { text: 'unpaid', poll: false, lock: false })
  })
  it('админка без поля paymentProvider — как раньше: ждём банк, закреплять нечего', () => {
    assert.deepEqual(donePayView({ ...base, paymentProvider: undefined }), { text: 'pending', poll: true, lock: false })
  })
  it('оплату начинали — сначала часто ждём, потом реже, потом без обещания и с «Проверить статус»', () => {
    assert.deepEqual(donePayView(base), { text: 'pending', poll: true, lock: true })
    assert.deepEqual(donePayView({ ...base, stage: 'slow' }), { text: 'pendingLong', poll: true, lock: true })
    assert.deepEqual(donePayView({ ...base, stage: 'over' }), { text: 'stale', poll: false, lock: true })
  })
  it('оплачен и отказ банка — итог сразу, признак не важен; после отказа способ можно сменить', () => {
    assert.deepEqual(donePayView({ ...base, paymentStatus: 'paid', flag: 'error' }), {
      text: 'paid',
      poll: false,
      lock: false,
    })
    assert.deepEqual(donePayView({ ...base, paymentStatus: 'failed' }), { text: 'failed', poll: false, lock: false })
  })
  it('деньги у банка (authorized) — ждём, даже если ссылка «не выдалась», и по тому же расписанию', () => {
    assert.deepEqual(donePayView({ ...base, paymentStatus: 'authorized', flag: 'error' }).text, 'pending')
    assert.deepEqual(donePayView({ ...base, paymentStatus: 'authorized', stage: 'slow' }).text, 'pendingLong')
    assert.deepEqual(donePayView({ ...base, paymentStatus: 'authorized', stage: 'over' }), {
      text: 'stale',
      poll: false,
      lock: true,
    })
  })
  it('онлайн-оплаты у страны нет — «заказ сохранён, магазин свяжется», без повтора и без ожидания банка', () => {
    const none = { ...base, none: true }
    const off = { text: 'unavailable', poll: false, lock: false }
    assert.deepEqual(donePayView({ ...none, paymentProvider: null }), off)
    assert.deepEqual(donePayView({ ...none, flag: 'error' }), off)
    assert.deepEqual(donePayView({ ...none, paymentStatus: 'failed' }), off)
    assert.deepEqual(donePayView(none), off)
  })
  it('онлайн-оплаты нет, а деньги уже пришли — итог оплаты важнее', () => {
    const none = { ...base, none: true }
    assert.deepEqual(donePayView({ ...none, paymentStatus: 'paid' }).text, 'paid')
    assert.deepEqual(donePayView({ ...none, paymentStatus: 'authorized' }), { text: 'pending', poll: true, lock: true })
  })
  it('заказ отменён (автоотмена неоплаченного) — «отменён», без опроса и без «Оплатить» тем же способом', () => {
    const off = { text: 'cancelled', poll: false, lock: false }
    assert.deepEqual(donePayView({ ...base, status: 'cancelled' }), off)
    assert.deepEqual(donePayView({ ...base, status: 'cancelled', paymentStatus: 'failed' }), off)
    assert.deepEqual(donePayView({ ...base, status: 'cancelled', paymentProvider: null }), off)
    assert.deepEqual(donePayView({ ...base, status: 'cancelled', flag: 'error' }), off)
    assert.deepEqual(donePayView({ ...base, status: 'cancelled', stage: 'slow' }), off)
  })
  it('отменён, а деньги пришли или возвращены — всё равно отмена: не «заказ оплачен», без опроса', () => {
    const off = { text: 'cancelled', poll: false, lock: false }
    assert.deepEqual(donePayView({ ...base, status: 'cancelled', paymentStatus: 'paid' }), off)
    assert.deepEqual(donePayView({ ...base, status: 'cancelled', paymentStatus: 'refunded' }), off)
    assert.deepEqual(donePayView({ ...base, status: 'cancelled', paymentStatus: 'authorized' }), off)
  })
  it('заказ возвращён (status: refunded) — тоже отмена: без «заказ оплачен» и без опроса', () => {
    const off = { text: 'cancelled', poll: false, lock: false }
    for (const paymentStatus of ['refunded', 'paid', 'pending']) {
      assert.deepEqual(donePayView({ ...base, status: 'refunded', paymentStatus }), off, paymentStatus)
    }
  })
  it('статус не «отменён» — решает оплата, как раньше', () => {
    assert.deepEqual(donePayView({ ...base, status: 'new' }), { text: 'pending', poll: true, lock: true })
  })
})

describe('payTextShown: одна тревога — текст страницы или сообщение кнопки «Оплатить»', () => {
  it('у кнопки своё сообщение — «оплата не прошла» и «не удалось открыть оплату» уступают ему', () => {
    assert.equal(payTextShown('failed', true), false)
    // П-2: «не удалось открыть… попробуйте ещё раз» над «оплата проверяется — не платите повторно».
    assert.equal(payTextShown('notOpened', true), false)
  })
  it('у кнопки сообщения нет — тревога страницы на месте', () => {
    assert.equal(payTextShown('failed', false), true)
    assert.equal(payTextShown('notOpened', false), true)
  })
  it('спокойные тексты и итог оплаты не прячутся: они не зовут платить ещё раз', () => {
    for (const text of ['paid', 'unpaid', 'pending', 'pendingLong', 'stale', 'unavailable', 'returned']) {
      assert.equal(payTextShown(text, true), true, text)
    }
  })
})

describe('cancelKind: что сказать об отменённом заказе', () => {
  const order = (paymentStatus: string, paymentMethod = 'card', status = 'cancelled') => ({
    status,
    paymentStatus,
    paymentMethod,
  })

  it('не отменён — не отмена, какой бы ни была оплата', () => {
    for (const status of ['new', 'awaiting_payment', 'paid', 'shipped', undefined]) {
      assert.equal(cancelKind({ status, paymentStatus: 'pending', paymentMethod: 'card' }), null, String(status))
    }
    assert.equal(cancelKind(order('paid', 'card', 'new')), null)
  })

  it('онлайн-заказ без денег (автоотмена) — «оплата не поступила»', () => {
    for (const method of ['card', 'sbp']) {
      assert.equal(cancelKind(order('pending', method)), 'unpaid', method)
      assert.equal(cancelKind(order('failed', method)), 'unpaid', method)
    }
    // Банк деньги только держал — при отмене отпустит: это не деньги магазина.
    assert.equal(cancelKind(order('authorized')), 'unpaid')
  })

  it('деньги пришли, а заказ отменён (возврат через Продамус руками) — «деньги вернём», не «оплата не поступила»', () => {
    assert.equal(cancelKind(order('paid')), 'refund')
    assert.equal(cancelKind(order('paid', 'sbp')), 'refund')
  })

  it('возврат отмечен — «деньги возвращены»', () => {
    assert.equal(cancelKind(order('refunded')), 'refunded')
  })

  it('заказ «счётом» и при получении — просто «заказ отменён»: онлайн его никто не оплачивал', () => {
    assert.equal(cancelKind(order('pending', 'invoice')), 'closed')
    assert.equal(cancelKind(order('failed', 'invoice')), 'closed')
    assert.equal(cancelKind(order('pending', 'cod')), 'closed')
    // Способа нет (старая админка) — тоже не «оплата не поступила».
    assert.equal(cancelKind({ status: 'cancelled', paymentStatus: 'pending' }), 'closed')
  })

  it('деньги важнее способа: оплаченный «счётом» и отменённый — тоже «деньги вернём»', () => {
    assert.equal(cancelKind(order('paid', 'invoice')), 'refund')
    assert.equal(cancelKind(order('refunded', 'cod')), 'refunded')
  })

  it('заказ возвращён (status: refunded) — как отмена с возвратом: «деньги возвращены», при paid — «деньги вернём»', () => {
    assert.equal(cancelKind(order('refunded', 'card', 'refunded')), 'returnRefunded')
    assert.equal(cancelKind(order('refunded', 'cod', 'refunded')), 'returnRefunded')
    assert.equal(cancelKind(order('pending', 'cod', 'refunded')), 'returnRefunded')
    assert.equal(cancelKind(order('paid', 'card', 'refunded')), 'returnRefund')
    assert.equal(cancelKind(order('paid', 'invoice', 'refunded')), 'returnRefund')
  })
})

describe('paymentCell: ячейка «Оплата» у закрытого заказа', () => {
  const order = (status: string, paymentStatus: string) => ({ status, paymentStatus, paymentMethod: 'card' })

  it('отменён, деньги пришли — «Ожидает возврата», а не админское «Оплачен» рядом с «деньги вернём»', () => {
    assert.equal(paymentCell(order('cancelled', 'paid')), 'refundDue')
  })
  it('отменён, возврат отмечен — «Возвращено»', () => {
    assert.equal(paymentCell(order('cancelled', 'refunded')), 'refunded')
  })
  it('возвращён (status: refunded) — так же: при paid «Ожидает возврата», иначе «Возвращено»', () => {
    assert.equal(paymentCell(order('refunded', 'paid')), 'refundDue')
    assert.equal(paymentCell(order('refunded', 'refunded')), 'refunded')
  })
  it('отменён без денег и открытый заказ — подпись админки', () => {
    for (const ps of ['pending', 'failed', 'authorized']) assert.equal(paymentCell(order('cancelled', ps)), null, ps)
    for (const ps of ['pending', 'paid', 'refunded']) assert.equal(paymentCell(order('new', ps)), null, ps)
  })
})

describe('orderPayNote: страница заказа с кнопкой «Оплатить»', () => {
  const base = { paymentStatus: 'pending', paymentProvider: 'prodamus' as string | null, stage: 'fast' as const }
  it('return (Продамус «Вернуться в магазин») — без тревоги, тем же способом, статус перечитывается', () => {
    assert.deepEqual(orderPayNote({ ...base, flag: 'return' }), {
      text: 'returned',
      alert: false,
      lock: true,
      poll: true,
    })
  })
  it('без признака, оплату начинали (ссылка из письма) — тоже тем же способом и с опросом', () => {
    assert.deepEqual(orderPayNote({ ...base, flag: null }), { text: 'returned', alert: false, lock: true, poll: true })
    assert.deepEqual(orderPayNote({ ...base, flag: null, stage: 'slow' }), {
      text: 'returned',
      alert: false,
      lock: true,
      poll: true,
    })
  })
  it('опрос кончился — текст без «обновится сам», способ по-прежнему закреплён', () => {
    assert.deepEqual(orderPayNote({ ...base, flag: null, stage: 'over' }), {
      text: 'stale',
      alert: false,
      lock: true,
      poll: false,
    })
    assert.deepEqual(orderPayNote({ ...base, flag: 'return', stage: 'over' }).text, 'stale')
  })
  it('failed — тревога и выбор способа', () => {
    assert.deepEqual(orderPayNote({ ...base, paymentProvider: 'tbank', flag: 'failed' }), {
      text: 'failed',
      alert: true,
      lock: false,
      poll: false,
    })
  })
  it('отказ по статусу заказа — текст отказа без тревоги, выбор способа', () => {
    assert.deepEqual(orderPayNote({ ...base, paymentStatus: 'failed', paymentProvider: 'tbank', flag: null }), {
      text: 'failed',
      alert: false,
      lock: false,
      poll: false,
    })
  })
  it('оплату не начинали — «ждёт оплаты», без закрепления и опроса', () => {
    assert.deepEqual(orderPayNote({ ...base, paymentProvider: null, flag: null }), {
      text: 'unpaid',
      alert: false,
      lock: false,
      poll: false,
    })
  })
  it('return без способа у заказа — закреплять нечего, но статус перечитываем', () => {
    const note = orderPayNote({ ...base, paymentProvider: null, flag: 'return' })
    assert.equal(note.lock, false)
    assert.equal(note.poll, true)
  })
  it('онлайн-оплаты у страны нет — «магазин свяжется», без тревоги, без закрепления и опроса', () => {
    const off = { text: 'unavailable', alert: false, lock: false, poll: false }
    for (const flag of [null, 'failed', 'return'] as const) {
      assert.deepEqual(orderPayNote({ ...base, flag, none: true }), off)
    }
    assert.deepEqual(orderPayNote({ ...base, paymentStatus: 'failed', paymentProvider: null, flag: null, none: true }), off)
  })
  it('заказ отменён — «отменён», без тревоги, без опроса, что бы ни было в адресе', () => {
    const off = { text: 'cancelled', alert: false, lock: false, poll: false }
    for (const flag of [null, 'failed', 'return'] as const) {
      assert.deepEqual(orderPayNote({ ...base, status: 'cancelled', flag }), off)
    }
    assert.deepEqual(orderPayNote({ ...base, status: 'cancelled', paymentStatus: 'failed', flag: null }), off)
    assert.deepEqual(orderPayNote({ ...base, status: 'cancelled', flag: null, stage: 'over' }), off)
    // Оплаченный и отменённый — тоже отмена: «деньги вернём», а не тревога и не опрос.
    assert.deepEqual(orderPayNote({ ...base, status: 'cancelled', paymentStatus: 'paid', flag: 'failed' }), off)
    assert.deepEqual(orderPayNote({ ...base, status: 'cancelled', flag: null, none: true }), off)
  })
  it('заказ возвращён (status: refunded) — как отменён: без тревоги и без опроса', () => {
    const off = { text: 'cancelled', alert: false, lock: false, poll: false }
    for (const paymentStatus of ['refunded', 'paid', 'pending']) {
      assert.deepEqual(orderPayNote({ ...base, status: 'refunded', paymentStatus, flag: 'return' }), off, paymentStatus)
    }
  })
})

describe('payStartProvider: какой способ отмечен у кнопки «Оплатить»', () => {
  const two = { providers: ['tbank', 'prodamus'], default: 'tbank' }
  it('банк отказал — отмечен другой способ, а не тот, которым только что отказали', () => {
    assert.equal(payStartProvider(two, 'prodamus', true), 'tbank')
    assert.equal(payStartProvider(two, 'tbank', true), 'prodamus')
  })
  it('банк отказал, а способ один — он и отмечен: выбирать не из чего', () => {
    assert.equal(payStartProvider({ providers: ['tbank'], default: 'tbank' }, 'tbank', true), 'tbank')
  })
  it('отказа не было — прежний способ заказа, иначе способ магазина по умолчанию', () => {
    assert.equal(payStartProvider(two, 'prodamus', false), 'prodamus')
    assert.equal(payStartProvider(two, null, false), 'tbank')
    assert.equal(payStartProvider(two, null, true), 'tbank')
  })
  it('прежнего способа в списке нет — способ по умолчанию; списка нет — пусто', () => {
    assert.equal(payStartProvider(two, 'ozon', false), 'tbank')
    assert.equal(payStartProvider({ providers: [], default: null }, 'tbank', true), '')
  })
})

describe('reorderLines: «Оформить заново» — позиции отменённого заказа в корзину', () => {
  const products = [
    { id: 'lash-a', variants: [{ sku: 'A-11C' }, { sku: 'A-12D' }] },
    { id: 'glue', variants: [{ sku: 'GLUE' }] },
  ]
  const items = [
    { sku: 'A-11C', qty: 2, isGift: false },
    { sku: 'GLUE', qty: 1, isGift: false },
  ]
  it('позиция находится по артикулу варианта — в корзину тем же количеством', () => {
    assert.deepEqual(reorderLines(items, products, []), {
      add: [
        { id: 'lash-a', variant: 'A-11C', qty: 2 },
        { id: 'glue', variant: 'GLUE', qty: 1 },
      ],
      found: 2,
    })
  })
  it('в корзине уже есть — добавляем только недостающее, не удваиваем', () => {
    assert.deepEqual(
      reorderLines(items, products, [
        { id: 'lash-a', variant: 'A-11C', qty: 1 },
        { id: 'glue', variant: 'GLUE', qty: 3 },
      ]),
      { add: [{ id: 'lash-a', variant: 'A-11C', qty: 1 }], found: 2 },
    )
  })
  it('подарок по промокоду и снятые с продажи позиции не возвращаются', () => {
    assert.deepEqual(
      reorderLines(
        [
          { sku: 'GIFT', qty: 1, isGift: true },
          { sku: 'GLUE', qty: 1, isGift: true },
          { sku: 'OLD-1', qty: 1, isGift: false },
        ],
        products,
        [],
      ),
      { add: [], found: 0 },
    )
  })
  it('количество — от 1 до 99, как в корзине', () => {
    assert.deepEqual(reorderLines([{ sku: 'GLUE', qty: 500, isGift: false }], products, []).add, [
      { id: 'glue', variant: 'GLUE', qty: 99 },
    ])
    assert.deepEqual(reorderLines([{ sku: 'GLUE', qty: 0, isGift: false }], products, []), { add: [], found: 0 })
  })
})

describe('payLock: смена способа закрыта, пока прежняя ссылка может быть оплачена', () => {
  it('способ у заказа есть и оплата не отклонена — закреплён', () => {
    assert.equal(payLock({ paymentStatus: 'pending', paymentProvider: 'prodamus', flag: null }), true)
    assert.equal(payLock({ paymentStatus: 'pending', paymentProvider: 'tbank', flag: 'return' }), true)
    assert.equal(payLock({ paymentStatus: 'authorized', paymentProvider: 'tbank', flag: null }), true)
  })
  it('способа нет или банк отказал — выбирать можно', () => {
    assert.equal(payLock({ paymentStatus: 'pending', paymentProvider: null, flag: null }), false)
    assert.equal(payLock({ paymentStatus: 'pending', paymentProvider: undefined, flag: null }), false)
    assert.equal(payLock({ paymentStatus: 'failed', paymentProvider: 'tbank', flag: null }), false)
    assert.equal(payLock({ paymentStatus: 'pending', paymentProvider: 'tbank', flag: 'failed' }), false)
  })
})

describe('pollStep: расписание опроса статуса', () => {
  /** Сколько миллисекунд ждём до опроса номер `n` от прочтения заказа. */
  const elapsed = (n: number) => Array.from({ length: n }, (_, i) => pollStep(i).delay ?? 0).reduce((a, b) => a + b, 0)

  it('D-10: сначала часто, с нарастающей паузой 2, 3, 5, 8, 13 с — пять опросов, а не двенадцать', () => {
    assert.deepEqual(
      Array.from({ length: FAST_POLLS }, (_, i) => pollStep(i)),
      [2000, 3000, 5000, 8000, 13_000].map((delay) => ({ stage: 'fast', delay })),
    )
    assert.equal(FAST_POLLS, 5)
  })
  it('потом раз в 30 с ещё около 10 минут', () => {
    assert.equal(SLOW_POLL_MS, 30_000)
    assert.ok(SLOW_POLLS * SLOW_POLL_MS >= 10 * 60_000)
    assert.deepEqual(pollStep(FAST_POLLS), { stage: 'slow', delay: 30_000 })
    assert.deepEqual(pollStep(FAST_POLLS + SLOW_POLLS - 1), { stage: 'slow', delay: 30_000 })
  })
  it('потом опроса нет — только кнопка «Проверить статус»', () => {
    assert.deepEqual(pollStep(FAST_POLLS + SLOW_POLLS), { stage: 'over', delay: null })
    assert.deepEqual(pollStep(1000), { stage: 'over', delay: null })
  })
  it('всё ожидание до «Проверить статус» не короче прежнего (12 × 3 с или 12 × 5 с и 20 × 30 с)', () => {
    const total = elapsed(FAST_POLLS + SLOW_POLLS)
    assert.ok(total >= 12 * 3000 + 20 * 30_000, `«заказ принят»: ${total}`)
    assert.ok(total >= 12 * 5000 + 20 * 30_000, `страница заказа: ${total}`)
  })
  it('в первую минуту — шесть запросов на вкладку, а не двенадцать-тринадцать', () => {
    let n = 1 // заказ читается сразу
    while (elapsed(n) <= 60_000) n += 1
    assert.equal(n, 6)
  })
})

describe('paymentUrl: куда можно увести покупателя платить', () => {
  it('https — да, ровно та строка, что пришла', () => {
    const url = 'https://securepay.tinkoff.ru/new/AbCd?x=1&y=%20'
    assert.equal(paymentUrl(url), url)
    assert.equal(paymentUrl('HTTPS://glass.payform.ru/pay/1'), 'HTTPS://glass.payform.ru/pay/1')
  })
  it('http, javascript:, data:, относительный адрес и мусор — нет', () => {
    for (const v of [
      'http://pay.example.com/form',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      '//pay.example.com/form',
      '/ru/checkout/done',
      'ftp://pay.example.com/',
      'не адрес',
      '',
      null,
      undefined,
      42,
      { href: 'https://pay.example.com' },
    ]) {
      assert.equal(paymentUrl(v), null, String(v))
    }
  })
  it('http только на свою машину (локальный стенд с моком админки) — браузер считает её безопасной', () => {
    assert.equal(paymentUrl('http://127.0.0.1:4710/__pay?order=1'), 'http://127.0.0.1:4710/__pay?order=1')
    assert.equal(paymentUrl('http://localhost:3000/pay'), 'http://localhost:3000/pay')
    assert.equal(paymentUrl('http://[::1]:8080/pay'), 'http://[::1]:8080/pay')
  })
  it('похожий на свою машину чужой адрес — нет', () => {
    assert.equal(paymentUrl('http://127.0.0.1.evil.example/pay'), null)
    assert.equal(paymentUrl('http://localhost.evil.example/pay'), null)
    assert.equal(paymentUrl('http://evil.example/127.0.0.1'), null)
  })
})

describe('renewIdempotencyKey: когда оформлять с новым ключом', () => {
  it('окончательный отказ ручки заказа с причиной — новый ключ: исправленная форма не получит старый ответ', () => {
    assert.equal(renewIdempotencyKey(400, { error: 'country' }), true)
    assert.equal(renewIdempotencyKey(409, { error: 'no-stock', slugs: ['x'] }), true)
    assert.equal(renewIdempotencyKey(422, { error: 'promo' }), true)
  })
  it('сеть, таймаут, 5xx — тот же ключ: повтор вернёт уже созданный заказ', () => {
    assert.equal(renewIdempotencyKey(null, null), false)
    assert.equal(renewIdempotencyKey(500, null), false)
    assert.equal(renewIdempotencyKey(501, { error: 'not-configured' }), false)
    assert.equal(renewIdempotencyKey(502, { error: 'upstream' }), false)
    assert.equal(renewIdempotencyKey(504, null), false)
  })
  it('4xx без разобранной причины или чужой код — тот же ключ: заказ мог и создаться', () => {
    assert.equal(renewIdempotencyKey(422, null), false)
    assert.equal(renewIdempotencyKey(409, '<html>'), false)
    assert.equal(renewIdempotencyKey(404, { error: 'not-found' }), false)
    assert.equal(renewIdempotencyKey(429, { error: 'upstream' }), false)
  })
})

describe('orderPaymentMethod и shopContacts: заказ без онлайн-оплаты', () => {
  it('онлайн-оплаты у страны нет — заказ «счётом»: админка не отменит его как неоплаченный', () => {
    assert.equal(orderPaymentMethod('card', true), 'invoice')
    assert.equal(orderPaymentMethod('sbp', true), 'invoice')
  })
  it('онлайн-оплата есть или магазин платит не онлайн — способ магазина', () => {
    assert.equal(orderPaymentMethod('card', false), 'card')
    assert.equal(orderPaymentMethod('cod', true), 'cod')
    assert.equal(orderPaymentMethod('cod', false), 'cod')
  })
  it('«магазин свяжется» — заказ «счётом», открытый и неоплаченный', () => {
    const o = { paymentMethod: 'invoice', status: 'new', paymentStatus: 'pending' }
    assert.equal(shopContacts(o), true)
    assert.equal(shopContacts({ ...o, paymentStatus: 'paid' }), false)
    assert.equal(shopContacts({ ...o, status: 'cancelled' }), false)
    assert.equal(shopContacts({ ...o, paymentMethod: 'card' }), false)
    assert.equal(shopContacts({ ...o, paymentMethod: 'cod' }), false)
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

/**
 * Статусы на странице заказа (аудит B-08): админка отдаёт подписи только
 * по-русски, и на /en и /ar покупатель читал «Новый», «Ожидает».
 */
describe('statusText: статус заказа на языке витрины по коду', () => {
  const kinds = [
    ['order', ORDER_STATUSES],
    ['payment', PAYMENT_STATUSES],
    ['delivery', DELIVERY_STATUSES],
  ] as const

  it('каждый код админки переведён на все три языка — русская подпись админки не нужна', () => {
    for (const lang of ['ru', 'en', 'ar'] as const) {
      for (const [kind, codes] of kinds) {
        for (const code of codes) {
          const text = statusText(CONTENT[lang].checkout.status.codes[kind], code, 'ПОДПИСЬ АДМИНКИ')
          assert.ok(text && text !== 'ПОДПИСЬ АДМИНКИ', `${lang} ${kind} ${code}`)
        }
      }
    }
  })
  it('en и ar — не кириллицей; ar — арабским письмом', () => {
    for (const [kind, codes] of kinds) {
      for (const code of codes) {
        assert.doesNotMatch(statusText(CONTENT.en.checkout.status.codes[kind], code, ''), /[а-яё]/i, `en ${kind} ${code}`)
        assert.match(statusText(CONTENT.ar.checkout.status.codes[kind], code, ''), /[\u0600-\u06ff]/, `ar ${kind} ${code}`)
      }
    }
  })
  it('по-английски и по-арабски — по коду, а не подписью админки', () => {
    assert.equal(statusText(CONTENT.en.checkout.status.codes.order, 'shipped', 'Отгружен'), 'Shipped')
    assert.equal(statusText(CONTENT.en.checkout.status.codes.payment, 'pending', 'Ожидает'), 'Awaiting payment')
    assert.equal(statusText(CONTENT.en.checkout.status.codes.delivery, 'in_transit', 'В пути'), 'In transit')
    assert.equal(statusText(CONTENT.ar.checkout.status.codes.order, 'new', 'Новый'), 'جديد')
  })
  it('по-русски — те же слова, что у админки (lib/orders/labels.ts): письмо и страница не спорят', () => {
    const ru = CONTENT.ru.checkout.status.codes
    assert.equal(ru.order.shipped, 'Отгружен')
    assert.equal(ru.order.awaiting_payment, 'Ожидает оплаты')
    assert.equal(ru.payment.failed, 'Ошибка')
    assert.equal(ru.delivery.in_transit, 'В пути')
  })
  it('незнакомый код — подпись админки: новый статус появится раньше перевода', () => {
    assert.equal(statusText(CONTENT.en.checkout.status.codes.order, 'on_hold', 'На удержании'), 'На удержании')
  })
  it('незнакомый код без подписи — сам код; ничего нет — пусто (ячейка покажет «—»)', () => {
    assert.equal(statusText(CONTENT.ar.checkout.status.codes.delivery, 'lost', ''), 'lost')
    assert.equal(statusText(CONTENT.ar.checkout.status.codes.delivery, '', ''), '')
  })
  it('код вроде constructor — не ключ словаря, а незнакомый код', () => {
    assert.equal(statusText(CONTENT.ru.checkout.status.codes.order, 'constructor', 'Подпись'), 'Подпись')
    assert.equal(statusText(CONTENT.ru.checkout.status.codes.order, 'toString', ''), 'toString')
  })
})

describe('payHelpOpen: «Не получается оплатить?» раскрыто сразу (поиск тупиков 09.11)', () => {
  it('оплата не прошла, не открылась или банк молчит — контакты сразу на виду', () => {
    for (const text of ['failed', 'notOpened', 'stale']) assert.equal(payHelpOpen(text), true, text)
  })
  it('заказ спокойно ждёт оплаты — свёрнуто: одна строка под кнопкой', () => {
    for (const text of ['unpaid', 'returned', 'pendingLong']) assert.equal(payHelpOpen(text), false, text)
  })
})

describe('16: quoteBlock — что мешает оформить по расчёту: остаток говорится раньше доставки', () => {
  const line = (kind: 'cost' | 'unknown', reason?: 'package_limit' | 'upstream') =>
    kind === 'cost' ? ({ kind: 'cost', amount: 350 } as const) : ({ kind: 'unknown', ...(reason ? { reason } : {}) } as const)
  it('99 шт. при остатке 25 и тяжёлая посылка — сначала остаток (тестировщик: «врёт про доставку»)', () => {
    assert.equal(quoteBlock({ fulfillable: false }, line('unknown', 'package_limit')), 'stock')
    assert.equal(quoteBlock({ fulfillable: false }, line('unknown')), 'stock')
    assert.equal(quoteBlock({ fulfillable: false }, line('cost')), 'stock')
  })
  it('всё в наличии: посылка не проходит — своя причина, иначе прежняя', () => {
    assert.equal(quoteBlock({ fulfillable: true }, line('unknown', 'package_limit')), 'delivery-limit')
    assert.equal(quoteBlock({ fulfillable: true }, line('unknown', 'upstream')), 'delivery')
    assert.equal(quoteBlock({ fulfillable: true }, line('unknown')), 'delivery')
  })
  it('ничего не мешает или расчёта на этот выбор нет — ничего', () => {
    assert.equal(quoteBlock({ fulfillable: true }, line('cost')), null)
    assert.equal(quoteBlock(null, line('cost')), null)
    // Без расчёта строка «не посчитали» не бывает (deliveryLine даёт pending), но и тогда — по строке.
    assert.equal(quoteBlock(null, line('unknown')), 'delivery')
  })
})

describe('16: promoSwap — второй код поверх действующего: на заказ один промокод', () => {
  it('действующий код не меняется молча: называем его', () => {
    for (const view of [
      { kind: 'applied', code: 'TEST', discount: 1000 },
      { kind: 'freeLater' },
      { kind: 'freePending' },
      { kind: 'freeAnyway' },
      { kind: 'later' },
      { kind: 'manager' },
    ] as const) {
      assert.equal(promoSwap('FREE', 'test', view), view.kind === 'applied' ? 'TEST' : 'test', view.kind)
    }
  })
  it('прежний код не действует, не проверен или поле то же — менять без вопроса', () => {
    for (const view of [
      { kind: 'none' },
      { kind: 'checking' },
      { kind: 'failed' },
      { kind: 'refused', reason: 'not_found' },
      { kind: 'noEffect' },
      { kind: 'noGain' },
    ] as const) {
      assert.equal(promoSwap('FREE', 'TEST', view), null, view.kind)
    }
    const applied = { kind: 'applied', code: 'TEST', discount: 1 } as const
    assert.equal(promoSwap(' test ', 'TEST', applied), null)
    // Пустое поле снимает код — это не второй код.
    assert.equal(promoSwap('  ', 'TEST', applied), null)
    assert.equal(promoSwap('FREE', '', applied), null)
  })
})

describe('16 (регрессии): cartQuotePause — пауза перед расчётом корзины', () => {
  it('с промокодом — коротко: покупательница ждёт скидку', () => {
    assert.equal(cartQuotePause('QA150'), CART_QUOTE_PAUSE_MS)
    assert.equal(CART_QUOTE_PAUSE_MS, 350)
  })
  it('без кода расчёт нужен только ради остатка — пауза длиннее, лимит по IP общий с оформлением', () => {
    // Медленные «+» (450 мс между нажатиями) с паузой 350 мс давали по запросу на нажатие:
    // 30 нажатий и оформление упирались в 40 расчётов в минуту с адреса — оформление
    // отвечало «слишком много запросов». С паузой длиннее шага нажатий — один расчёт.
    assert.equal(cartQuotePause(null), CART_STOCK_PAUSE_MS)
    assert.equal(cartQuotePause(''), CART_STOCK_PAUSE_MS)
    assert.equal(cartQuotePause('   '), CART_STOCK_PAUSE_MS)
    assert.ok(CART_STOCK_PAUSE_MS >= 1000, `${CART_STOCK_PAUSE_MS}`)
    // Предупреждение об остатке не должно запаздывать заметно дольше пары секунд.
    assert.ok(CART_STOCK_PAUSE_MS <= 1500, `${CART_STOCK_PAUSE_MS}`)
  })
})

describe('noticeHelp: что рядом с отказом на оформлении (поиск тупиков 09.11)', () => {
  const none = { send: null, quote: null, deliveryUnknown: false, outOfStock: false, named: false }
  it('текст зовёт написать — контакты рядом', () => {
    for (const send of ['invalid', 'bad-request', 'not-configured', 'country', 'nothing-to-pay', 'payments-off', 'no-delivery'] as const) {
      assert.equal(noticeHelp({ ...none, send }).contacts, true, send)
    }
    assert.equal(noticeHelp({ ...none, quote: 'not-configured' }).contacts, true)
    assert.equal(noticeHelp({ ...none, deliveryUnknown: true }).contacts, true)
  })
  it('нет в наличии или снято — путь в корзину: там позицию убирают', () => {
    assert.equal(noticeHelp({ ...none, send: 'no-stock' }).cart, true)
    assert.equal(noticeHelp({ ...none, send: 'unavailable' }).cart, true)
    assert.equal(noticeHelp({ ...none, quote: 'unavailable' }).cart, true)
    assert.equal(noticeHelp({ ...none, outOfStock: true }).cart, true)
  })
  it('магазин не подтвердил названные позиции — можно и убрать их в корзине', () => {
    assert.equal(noticeHelp({ ...none, quote: 'upstream', named: true }).cart, true)
    assert.equal(noticeHelp({ ...none, quote: 'upstream' }).cart, false)
  })
  it('лимит лечится повтором — ни контактов, ни корзины', () => {
    assert.deepEqual(noticeHelp({ ...none, quote: 'rate' }), { contacts: false, cart: false })
    assert.deepEqual(noticeHelp({ ...none, send: 'rate' }), { contacts: false, cart: false })
    assert.deepEqual(noticeHelp(none), { contacts: false, cart: false })
  })
  it('магазин не отвечает — контакты рядом с повтором: сбой может затянуться (ревью, мелочь 4)', () => {
    assert.deepEqual(noticeHelp({ ...none, quote: 'upstream' }), { contacts: true, cart: false })
    assert.deepEqual(noticeHelp({ ...none, send: 'upstream' }), { contacts: true, cart: false })
  })
  it('отказ отправки важнее расчёта: говорим о нём', () => {
    assert.deepEqual(noticeHelp({ ...none, send: 'rate', quote: 'not-configured' }), { contacts: false, cart: false })
  })
})
