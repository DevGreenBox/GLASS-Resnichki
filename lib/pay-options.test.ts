/**
 * Варианты оплаты покупательницы — в рублях, в долларах, в евро (пачка 11):
 * разбор ответа админки, суммы в валюте, «без иностранных — как раньше».
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  NO_COUNTRY_OPTIONS,
  RUB_OPTION,
  choiceShown,
  foreignShown,
  isOptionId,
  optionBelowMin,
  optionOff,
  parseRefusal,
  foreignCharge,
  formatRate,
  optionCharge,
  optionOfCurrency,
  optionUnavailable,
  optionsFor,
  optionLocked,
  paymentLineKind,
  parseForeign,
  parseOption,
  parseOptions,
  parseOrderPayment,
  parseRate,
  pickOption,
  rateDay,
  startOption,
  type PayOption,
} from './pay-options.ts'

const provider = (v: unknown) => v === 'prodamus' || v === 'tbank'
const rate = { value: '92.1234', date: '2026-11-06', source: 'cbr' }
const RUB: PayOption = { id: 'card_rub', currency: 'RUB', provider: 'prodamus' }
const SBP: PayOption = { id: 'sbp_rub', currency: 'RUB', provider: 'prodamus' }
const USD: PayOption = { id: 'card_usd', currency: 'USD', provider: 'prodamus', rate: { value: 92.1234, date: '2026-11-06', source: 'cbr' } }
const EUR: PayOption = { id: 'card_eur', currency: 'EUR', provider: 'prodamus', rate: { value: 99.5, date: '2026-11-06', source: 'manual' } }

describe('parseOptions: ответ GET /payments/options', () => {
  it('рубли и валюты по договору, в порядке админки', () => {
    const got = parseOptions(
      {
        options: [
          { id: 'card_rub', currency: 'RUB', provider: 'prodamus' },
          { id: 'card_usd', currency: 'USD', provider: 'prodamus', rate },
          { id: 'card_eur', currency: 'EUR', provider: 'prodamus', rate: { value: 99.5, date: '2026-11-06', source: 'manual' } },
        ],
      },
      provider,
    )
    assert.deepEqual(got, [RUB, USD, EUR])
  })
  it('иностранный без курса или с курсом не по форме — не показывается', () => {
    const got = parseOptions(
      {
        options: [
          RUB,
          { id: 'card_usd', currency: 'USD', provider: 'prodamus' },
          { id: 'card_eur', currency: 'EUR', provider: 'prodamus', rate: { value: '0', date: '2026-11-06' } },
        ],
      },
      provider,
    )
    assert.deepEqual(got, [RUB])
  })
  it('мусор, неизвестный провайдер и повтор — пропускаются; не ответ по договору — null', () => {
    const got = parseOptions(
      {
        options: [RUB, RUB, { id: 'USD', currency: 'USD', provider: 'prodamus', rate }, { id: 'card_usd', currency: 'USD', provider: 'paypal', rate }, null],
      },
      provider,
    )
    assert.deepEqual(got, [RUB])
    assert.equal(parseOptions({ providers: ['tbank'] }, provider), null)
    assert.equal(parseOptions(null, provider), null)
  })
})

describe('parseRate, parseForeign, parseOrderPayment', () => {
  it('курс: строка NUMERIC, дата ГГГГ-ММ-ДД, источник ЦБ или магазин', () => {
    assert.deepEqual(parseRate(rate), USD.rate)
    assert.deepEqual(parseRate({ value: 99.5, date: '2026-11-06', source: 'manual' }), EUR.rate)
    assert.equal(parseRate({ value: '92', date: '06.11.2026' }), null)
    assert.equal(parseRate({ value: 'abc', date: '2026-11-06' }), null)
  })
  it('суммы в валюте из расчёта; рубли и мусор — мимо', () => {
    assert.deepEqual(parseForeign({ USD: { amount: '25.37', rate: '92.1234', date: '2026-11-06', source: 'cbr' }, RUB: { amount: '2300' }, eur: {} }), {
      USD: { amount: 25.37, rate: USD.rate },
    })
    assert.equal(parseForeign({}), undefined)
    assert.equal(parseForeign(null), undefined)
  })
  it('оплата заказа в валюте; рубли — null (страница как раньше)', () => {
    assert.deepEqual(parseOrderPayment({ currency: 'USD', amount: '25.37', rate }), { currency: 'USD', amount: 25.37, rate: USD.rate })
    assert.deepEqual(parseOrderPayment({ currency: 'EUR', amount: 23.12 }), { currency: 'EUR', amount: 23.12 })
    assert.equal(parseOrderPayment({ currency: 'RUB', amount: '2300' }), null)
    assert.equal(parseOrderPayment(undefined), null)
  })
})

describe('выбор варианта', () => {
  it('один вариант — блока нет, витрина как раньше; карта и СБП — выбор, хоть оба в рублях', () => {
    assert.equal(choiceShown([]), false)
    assert.equal(choiceShown([RUB]), false)
    assert.equal(choiceShown([RUB, SBP]), true)
    assert.equal(foreignShown([RUB, SBP]), false)
    assert.equal(foreignShown([RUB, USD]), true)
    assert.equal(choiceShown([RUB, USD]), true)
    assert.equal(choiceShown([RUB, USD, EUR]), true)
  })
  it('варианты по стране — как списки способов; нет страны — «остальные страны»', () => {
    const all = { byCountry: { KZ: [RUB, USD] }, rest: [RUB] }
    assert.deepEqual(optionsFor(all, 'kz'), [RUB, USD])
    assert.deepEqual(optionsFor(all, 'AE'), [RUB])
    assert.deepEqual(optionsFor(NO_COUNTRY_OPTIONS, 'RU'), [])
  })
  it('отмечен выбранный, пока он есть, иначе первый; по валюте оплаты заказа — тот же вариант', () => {
    assert.equal(pickOption([RUB, USD], 'card_usd'), 'card_usd')
    assert.equal(pickOption([RUB], 'card_usd'), RUB_OPTION)
    assert.equal(pickOption([], 'card_usd'), '')
    assert.equal(optionOfCurrency([RUB, USD, EUR], 'EUR'), 'card_eur')
    assert.equal(optionOfCurrency([RUB, USD], null), 'card_rub')
    assert.equal(optionOfCurrency([RUB], 'USD'), null)
  })
  it('«Оплатить заново»: начинали — вариант валюты оплаты, нет — выбранный на оформлении, нет — первый', () => {
    assert.equal(startOption([RUB, USD, EUR], 'card_eur', 'card_usd'), 'card_eur')
    assert.equal(startOption([RUB, USD, EUR], null, 'card_usd'), 'card_usd')
    assert.equal(startOption([RUB, USD], 'card_eur', 'card_usd'), 'card_usd')
    assert.equal(startOption([RUB, USD], 'card_eur', 'card_eur'), 'card_rub')
    assert.equal(startOption([RUB, USD], null, null), 'card_rub')
  })
})

describe('parseOption, optionUnavailable: граница ручек', () => {
  it('вариант по форме уходит всегда, провайдер — из вариантов страны; не по форме — как раньше', () => {
    assert.deepEqual(parseOption('card_usd', [RUB, USD]), { id: 'card_usd', provider: 'prodamus' })
    assert.deepEqual(parseOption('card_eur', [RUB, USD]), { id: 'card_eur' })
    assert.deepEqual(parseOption('card_eur', []), { id: 'card_eur' })
    for (const bad of [undefined, null, '', 'USD', 'card_USD', 'card_usd ', 42, ['card_usd']]) {
      assert.equal(parseOption(bad, [RUB, USD]), undefined)
    }
  })
  it('422 option_unavailable — в code или в reason; прочий 422 и иной статус — нет', () => {
    assert.equal(optionUnavailable({ status: 422, detail: { code: 'option_unavailable' } }), true)
    assert.equal(optionUnavailable({ status: 422, detail: { code: 'validation_error', reason: 'option_unavailable' } }), true)
    assert.equal(optionUnavailable({ status: 422, detail: { code: 'validation_error' } }), false)
    assert.equal(optionUnavailable({ status: 409, detail: { code: 'option_unavailable' } }), false)
    assert.equal(optionUnavailable({ status: 422 }), false)
  })
})

describe('суммы в валюте', () => {
  it('рубли / курс, округление вверх до цента — как у админки', () => {
    assert.equal(foreignCharge(2300, 92.1234), 24.97)
    assert.equal(foreignCharge(9200, 92), 100)
    assert.equal(foreignCharge(9201, 92), 100.02)
    assert.equal(foreignCharge(0.3, 0.1), 3)
  })

  it('не число не роняет отрисовку: BigInt(NaN) бросал бы RangeError, а сумма равна нулю (ревью, мелочь 8)', () => {
    assert.equal(foreignCharge(Number.NaN, 92), 0)
    assert.equal(foreignCharge(100, Number.NaN), 0)
    assert.equal(foreignCharge(Number.POSITIVE_INFINITY, 92), 0)
    assert.equal(foreignCharge(100, Number.POSITIVE_INFINITY), 0)
  })
  it('курс с 5–6 знаками — как у админки: справочная цена сходится с суммой к оплате (ревью второго круга, мелочь 10)', () => {
    // Случай, где округление курса до 4 знаков давало на цент меньше суммы к оплате.
    assert.equal(foreignCharge(5600, 82.123456), 68.2)
    // То же правило, что rubKopToForeignMinor админки: копейки * 1e6 / курс в миллионных, вверх.
    const admin = (rub: number, micro: number) => {
      const m = BigInt(micro)
      return Number((BigInt(Math.round(rub * 100)) * BigInt(1_000_000) + m - BigInt(1)) / m) / 100
    }
    for (const micro of [82123456, 92123450, 79999950, 100000050, 81794749, 95555555, 921234, 1, 82138600]) {
      for (const rub of [0.01, 1, 99.99, 890, 1290.5, 2300, 9200, 9201, 150000, 987654.32]) {
        assert.equal(foreignCharge(rub, micro / 1e6), admin(rub, micro), `${rub} ₽ по ${micro / 1e6}`)
      }
    }
  })
  it('нулевая и отрицательная сумма или курс — ноль, как у админки', () => {
    assert.equal(foreignCharge(0, 92), 0)
    assert.equal(foreignCharge(-5, 92), 0)
    assert.equal(foreignCharge(100, 0), 0)
  })
  it('подпись курса — все знаки, что есть, а не округлённые до четырёх', () => {
    assert.match(formatRate(82.123456, 'en-US'), /82\.123456/)
    assert.match(formatRate(82.1386, 'en-US'), /82\.1386(?!\d)/)
    assert.match(formatRate(95, 'en-US'), /95\.00(?!\d)/)
  })
  it('сумма варианта — из расчёта, а без него — по курсу варианта; рубли — итог', () => {
    const foreign = { USD: { amount: 25.37, rate: USD.rate! } }
    assert.deepEqual(optionCharge(USD, 2300, foreign), { amount: 25.37, currency: 'USD', rate: USD.rate })
    assert.deepEqual(optionCharge(EUR, 2300), { amount: 23.12, currency: 'EUR', rate: EUR.rate })
    assert.deepEqual(optionCharge(RUB, 2300, foreign), { amount: 2300, currency: 'RUB' })
    assert.equal(optionCharge({ id: 'card_usd', currency: 'USD', provider: 'prodamus' }, 2300), null)
  })
  it('дата курса — ДД.ММ', () => {
    assert.equal(rateDay('2026-11-06'), '06.11')
  })
  it('строка об оплате в валюте: пришли деньги — «Оплачено», ждём банк — «К оплате», отказ — нет', () => {
    assert.equal(paymentLineKind('paid'), 'paid')
    assert.equal(paymentLineKind('refunded'), 'paid')
    assert.equal(paymentLineKind('pending'), 'due')
    assert.equal(paymentLineKind('failed'), null)
    assert.equal(paymentLineKind(''), null)
  })
})

describe('С-1: «Оплатить заново» с вариантами — сменить ₽ ↔ $ ↔ € можно', () => {
  it('начатая оплата сама по себе вариант не закрепляет: у Продамуса отказ банка статус не меняет, и закрепление было бы вечным', () => {
    // Раньше закрепляло `lock` (оплату начинали и банк не отказал) — у Продамуса это навсегда.
    assert.equal(optionLocked(true, false, 'card_rub'), false)
  })
  it('закрепляет только ответ админки busy (живая ссылка в другой валюте), пока не истёк его срок', () => {
    assert.equal(optionLocked(true, true, 'card_rub'), true)
    // Срок истёк — родитель снимает held, выбор снова виден.
    assert.equal(optionLocked(true, false, 'card_usd'), false)
  })
  it('нечего закреплять — без прежнего варианта; без иностранных вариантов — режима нет', () => {
    assert.equal(optionLocked(true, true, null), false)
    assert.equal(optionLocked(false, true, 'card_rub'), false)
  })
})

describe('С-2: «К оплате» в валюте — только у открытого заказа', () => {
  it('отменён, на проверке, поздние деньги — «К оплате» нет; «Оплачено» остаётся', () => {
    assert.equal(paymentLineKind('pending', false), null)
    assert.equal(paymentLineKind('paid', false), 'paid')
    assert.equal(paymentLineKind('refunded', false), 'paid')
  })
  it('открытый заказ ждёт банк — «К оплате»', () => {
    assert.equal(paymentLineKind('pending', true), 'due')
    assert.equal(paymentLineKind('pending'), 'due')
  })
})

// Решение владельца 09.11.2026: карта РФ, СБП, Visa/Mastercard в евро; заказ ниже минимума до страницы
// Продамуса не доходит, вариант виден с причиной.
describe('варианты 09.11: СБП, минимум, тестовый терминал', () => {
  const EUR10: PayOption = {
    id: 'card_eur',
    currency: 'EUR',
    provider: 'prodamus',
    rate: { value: 100, date: '2026-11-09', source: 'cbr' },
    minAmount: 10,
  }
  it('sbp_rub по форме договора; ответ админки сохраняет минимум и пометку теста', () => {
    assert.equal(isOptionId('sbp_rub'), true)
    assert.equal(isOptionId('sbp'), false)
    const got = parseOptions(
      {
        options: [
          { id: 'card_rub', currency: 'RUB', provider: 'tbank', test: true },
          { id: 'sbp_rub', currency: 'RUB', provider: 'tbank', test: true },
          { id: 'card_eur', currency: 'EUR', provider: 'prodamus', rate: { value: '100', date: '2026-11-09', source: 'cbr' }, minAmount: '10.00' },
        ],
      },
      () => true,
    )
    assert.deepEqual(got?.map((o) => [o.id, o.test ?? false, o.minAmount ?? null]), [
      ['card_rub', true, null],
      ['sbp_rub', true, null],
      ['card_eur', false, 10],
    ])
  })
  it('граница минимума считается в центах: 10,00 € можно, 9,99 € нет', () => {
    assert.equal(optionBelowMin(EUR10, 10), false)
    assert.equal(optionBelowMin(EUR10, 9.99), true)
    assert.equal(optionBelowMin(RUB, 1), false)
  })
  it('сумма из расчёта главнее пересчёта; суммы ещё нет — вариант не закрыт', () => {
    assert.equal(optionOff(EUR10, null), false)
    assert.equal(optionOff(EUR10, 1000), false)
    assert.equal(optionOff(EUR10, 999), true)
    const foreign = { EUR: { amount: 12, rate: { value: 100, date: '2026-11-09', source: 'cbr' as const } } }
    assert.equal(optionOff(EUR10, 999, foreign), false)
    assert.equal(optionOff(RUB, 1), false)
  })
  it('стал недоступен — отмечен первый доступный; снова доступен — выбор покупательницы', () => {
    const list = [RUB, SBP, EUR10]
    assert.equal(pickOption(list, 'card_eur', (o) => optionOff(o, 500)), 'card_rub')
    assert.equal(pickOption(list, 'card_eur', (o) => optionOff(o, 1500)), 'card_eur')
    assert.equal(pickOption([EUR10], 'card_eur', (o) => optionOff(o, 500)), '')
  })
  it('«Оплатить заново»: карта и СБП оба в рублях — точнее выбранный на оформлении', () => {
    assert.equal(startOption([RUB, SBP, EUR10], 'card_rub', 'sbp_rub'), 'sbp_rub')
    assert.equal(startOption([RUB, SBP, EUR10], 'card_eur', 'sbp_rub'), 'card_eur')
  })
  it('причина отказа админки: ниже минимума с суммами, остальное — общий текст', () => {
    assert.deepEqual(parseRefusal({ reason: 'below_min', currency: 'EUR', minAmount: '10.00', amount: '5.00' }), {
      reason: 'below_min',
      currency: 'EUR',
      min: 10,
      amount: 5,
    })
    assert.deepEqual(parseRefusal({ reason: 'rejected', currency: 'EUR' }), { reason: 'other' })
    assert.deepEqual(parseRefusal(undefined), { reason: 'other' })
  })
})
