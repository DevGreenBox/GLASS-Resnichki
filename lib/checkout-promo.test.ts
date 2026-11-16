/**
 * Промокод в корзине и на оформлении: какой код уходит в админку, что хранится
 * с корзиной, что писать под полем по ответу расчёта и когда не отправлять
 * заказ (аудит A-07…A-10, E-20). Запуск: `pnpm test`.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  PROMO_KINDS,
  PROMO_MAX,
  PROMO_REASONS,
  promoApply,
  promoDelivery,
  promoInputCode,
  promoKindOf,
  promoPending,
  promoReasonOf,
  promoToCarry,
  promoView,
  quotePromo,
  samePromo,
  storedPromo,
  type PromoKind,
} from './checkout-pay.ts'
import { quoteBody } from './checkout-delivery.ts'
import { CONTENT } from './content.ts'

/** Ответ расчёта админки — только то, что читает промокод. */
const quote = (
  promo: Partial<{ applied: boolean; code: string | null; reason: string | null; kind: PromoKind | null }>,
  discountTotal = 0,
) => ({
  discountTotal,
  promo: { applied: false, code: null, reason: null, discount: discountTotal, ...promo },
})

describe('promoInputCode: какой код уходит в админку', () => {
  it('без пробелов по краям', () => {
    assert.equal(promoInputCode('  QA150 '), 'QA150')
  })
  it('A-10: регистр как ввёл покупатель — сравнивает админка (promo_codes.code — citext)', () => {
    assert.equal(promoInputCode('qa150'), 'qa150')
    assert.equal(promoInputCode('Весна15'), 'Весна15')
  })
  it('длиннее 64 знаков — обрезается: длиннее кода в админке не бывает', () => {
    assert.equal(promoInputCode('A'.repeat(80)).length, PROMO_MAX)
  })
})

describe('storedPromo: промокод в хранилище вместе с корзиной', () => {
  it('A-09: хранится любой код, а не только демонстрационные', () => {
    assert.equal(storedPromo('QA150'), 'QA150')
    assert.equal(storedPromo('SUMMER15'), 'SUMMER15')
  })
  it('пустой, из пробелов, не строка — промокода нет', () => {
    assert.equal(storedPromo(''), null)
    assert.equal(storedPromo('   '), null)
    assert.equal(storedPromo(null), null)
    assert.equal(storedPromo(undefined), null)
    assert.equal(storedPromo(42), null)
  })
  it('пробелы по краям из старой записи — снимаются', () => {
    assert.equal(storedPromo(' QA150 '), 'QA150')
  })
})

describe('samePromo и promoPending: набранный код против применённого', () => {
  it('регистр и пробелы — тот же код', () => {
    assert.equal(samePromo('qa150 ', 'QA150'), true)
    assert.equal(samePromo('QA150', 'QA15'), false)
  })
  it('ничего не набрано и ничего не применено — ждать нечего', () => {
    assert.equal(promoPending('', ''), false)
    assert.equal(promoPending('  ', ''), false)
  })
  it('в поле применённый код — ждать нечего', () => {
    assert.equal(promoPending(' qa150', 'QA150'), false)
  })
  it('набран, но не применён — заказ не уходит, пока не нажмут «Применить»', () => {
    assert.equal(promoPending('QA150', ''), true)
  })
  it('A-07: применён один, в поле набран другой — тоже ждём «Применить»', () => {
    assert.equal(promoPending('OWM20', 'QA150'), true)
  })
  it('код стёрт, а «Применить» не нажато — заказ не уходит молча с прежним', () => {
    assert.equal(promoPending('', 'QA150'), true)
  })
})

describe('promoReasonOf: причина отказа из ответа админки', () => {
  it('причины из контракта — как есть', () => {
    for (const r of PROMO_REASONS) assert.equal(promoReasonOf(r), r)
  })
  it('незнакомая строка, разметка, не строка — причины нет (общий текст)', () => {
    assert.equal(promoReasonOf('new_reason'), null)
    assert.equal(promoReasonOf('<b>'), null)
    assert.equal(promoReasonOf(null), null)
    assert.equal(promoReasonOf(1), null)
  })
})

describe('promoView: что писать под полем промокода', () => {
  it('через менеджера поля города нет: «после выбора города» не обещаем, код передаём в заявке (ревью, мелочь 1)', () => {
    const free = quote({ kind: 'free_delivery' })
    assert.deepEqual(promoView({ applied: 'FREE', quote: free, failed: false, delivery: 'none', manager: true }), { kind: 'manager' })
    assert.deepEqual(promoView({ applied: 'FREE', quote: free, failed: false, delivery: 'failed', manager: true }), { kind: 'manager' })
    const unknown = quote({})
    assert.deepEqual(promoView({ applied: 'X', quote: unknown, failed: false, delivery: 'none', manager: true }), { kind: 'manager' })
  })

  it('через менеджера применённый код и отказ говорят как обычно', () => {
    const applied = quote({ applied: true, code: 'QA150' }, 100)
    assert.equal(promoView({ applied: 'QA150', quote: applied, failed: false, manager: true }).kind, 'applied')
    const refused = quote({ reason: 'expired' })
    assert.equal(promoView({ applied: 'QA150', quote: refused, failed: false, manager: true }).kind, 'refused')
  })

  it('кода нет — ничего, даже если расчёт есть', () => {
    assert.deepEqual(promoView({ applied: '', quote: quote({}), failed: false }), { kind: 'none' })
  })
  it('код применён, расчёта ещё нет — проверяем', () => {
    assert.deepEqual(promoView({ applied: 'QA150', quote: null, failed: false }), { kind: 'checking' })
  })
  it('расчёт не удался — так и сказать, а не «применён» или «нет такого»', () => {
    assert.deepEqual(promoView({ applied: 'QA150', quote: null, failed: true }), { kind: 'failed' })
  })
  it('прежний расчёт на этот же код есть — показываем его, сбой нового не мигает', () => {
    const view = promoView({ applied: 'QA150', quote: quote({ applied: true, code: 'QA150' }, 129), failed: true })
    assert.equal(view.kind, 'applied')
  })
  it('админка применила — её код и её скидка', () => {
    assert.deepEqual(promoView({ applied: 'qa150', quote: quote({ applied: true, code: 'QA150' }, 129), failed: false }), {
      kind: 'applied',
      code: 'QA150',
      discount: 129,
    })
  })
  it('применила, но кода не назвала — код покупателя', () => {
    const view = promoView({ applied: 'QA150', quote: quote({ applied: true }, 129), failed: false })
    assert.deepEqual(view, { kind: 'applied', code: 'QA150', discount: 129 })
  })
  it('код действует, а скидки в расчёте нет (бесплатная доставка до выбора города) — «принят, скидка позже»', () => {
    assert.deepEqual(promoView({ applied: 'FREESHIP', quote: quote({ applied: false, reason: null }), failed: false }), {
      kind: 'later',
    })
  })
  it('A-08: отказ с причиной — причина', () => {
    assert.deepEqual(promoView({ applied: 'OLD', quote: quote({ reason: 'expired' }), failed: false }), {
      kind: 'refused',
      reason: 'expired',
    })
  })
  it('E-20: неизвестный код — расчёт админки отвечает `inactive`', () => {
    assert.deepEqual(promoView({ applied: 'GLASS10', quote: quote({ reason: 'inactive' }), failed: false }), {
      kind: 'refused',
      reason: 'inactive',
    })
  })
  it('отказ с незнакомой причиной — всё равно отказ, текст общий', () => {
    assert.deepEqual(promoView({ applied: 'X', quote: quote({ reason: 'new_reason' }), failed: false }), {
      kind: 'refused',
      reason: null,
    })
  })
  it('заказ отвергнут по промокоду — верх берёт причина заказа, а не «применён» расчёта', () => {
    // Расчёт идёт без почты и код «на покупателя» пропускает; заказ с почтой — нет.
    const view = promoView({
      applied: 'QA150',
      quote: quote({ applied: true, code: 'QA150' }, 129),
      failed: false,
      refusal: 'per_customer_limit_reached',
    })
    assert.deepEqual(view, { kind: 'refused', reason: 'per_customer_limit_reached' })
  })
  it('заказ отвергнут по промокоду без причины — отказ с общим текстом', () => {
    assert.deepEqual(promoView({ applied: 'QA150', quote: null, failed: false, refusal: null }), {
      kind: 'refused',
      reason: null,
    })
  })
})

describe('promoKindOf: вид промокода из расчёта', () => {
  it('виды из контракта — как есть', () => {
    for (const k of PROMO_KINDS) assert.equal(promoKindOf(k), k)
  })
  it('незнакомый, null, не строка — вида нет', () => {
    assert.equal(promoKindOf('cashback'), null)
    assert.equal(promoKindOf(null), null)
    assert.equal(promoKindOf(undefined), null)
    assert.equal(promoKindOf(1), null)
  })
})

describe('promoView: принятый код без эффекта — почему, по виду (A-08 Б)', () => {
  const noEffect = (kind: PromoKind | null) => quote({ applied: false, reason: null, kind })
  it('бесплатная доставка до выбора города — «применится после выбора города»', () => {
    assert.deepEqual(promoView({ applied: 'FREESHIP', quote: noEffect('free_delivery'), failed: false }), {
      kind: 'freeLater',
    })
    // Корзина доставку не считает — там всегда так.
    assert.deepEqual(
      promoView({ applied: 'FREESHIP', quote: noEffect('free_delivery'), failed: false, delivery: 'none' }),
      { kind: 'freeLater' },
    )
  })
  it('9а+: город выбран, а стоимость не посчитана (СДЭК не ответил) — «когда доставка будет посчитана»', () => {
    assert.deepEqual(
      promoView({ applied: 'FREESHIP', quote: noEffect('free_delivery'), failed: false, delivery: 'failed' }),
      { kind: 'freePending' },
    )
  })
  it('бесплатная доставка, а доставка посчитана и бесплатна без кода — «и так бесплатна»', () => {
    assert.deepEqual(
      promoView({ applied: 'FREESHIP', quote: noEffect('free_delivery'), failed: false, delivery: 'calculated' }),
      { kind: 'freeAnyway' },
    )
  })
  it('процент, сумма, «N по цене M» без скидки — «к этим товарам не действует», с доставкой и без', () => {
    for (const kind of ['percent', 'fixed', 'bogo'] as const) {
      for (const delivery of ['none', 'failed', 'calculated'] as const) {
        assert.deepEqual(promoView({ applied: 'CAT10', quote: noEffect(kind), failed: false, delivery }), {
          kind: 'noEffect',
        })
      }
    }
  })
  it('вида нет (админка до 04.11) — как раньше: «скидка с доставкой», с доставкой — «скидки не даёт»', () => {
    assert.deepEqual(promoView({ applied: 'X', quote: noEffect(null), failed: false }), { kind: 'later' })
    assert.deepEqual(promoView({ applied: 'X', quote: noEffect(null), failed: false, delivery: 'calculated' }), {
      kind: 'noGain',
    })
  })
  it('применён или отвергнут — вид не меняет ответа', () => {
    assert.equal(
      promoView({ applied: 'F', quote: quote({ applied: true, code: 'F', kind: 'free_delivery' }), failed: false }).kind,
      'applied',
    )
    assert.deepEqual(
      promoView({ applied: 'F', quote: quote({ reason: 'expired', kind: 'free_delivery' }), failed: false }),
      { kind: 'refused', reason: 'expired' },
    )
  })
  for (const lang of ['ru', 'en', 'ar'] as const) {
    it(`${lang}: у каждого «без эффекта» свой текст`, () => {
      const t = CONTENT[lang]
      const texts = [t.cart.promoFreeLater, t.cart.promoFreePending, t.cart.promoFreeAnyway, t.cart.promoNoEffect, t.cart.promoLater]
      for (const text of texts) assert.ok(text.trim())
      assert.equal(new Set(texts).size, texts.length)
    })
  }
})

describe('promoDelivery: посчитана ли доставка в расчёте (calculated, пачка 9а+)', () => {
  const q = (delivery: { available: boolean; calculated?: boolean }) => ({ delivery: { free: false, cost: 0, ...delivery } })
  it('назначение не выбрано или расчёта нет — none', () => {
    assert.equal(promoDelivery(q({ available: true, calculated: true }), false), 'none')
    assert.equal(promoDelivery(null, true), 'none')
  })
  it('calculated решает: посчитана — calculated; не считали (СДЭК выключен), хотя available — failed', () => {
    assert.equal(promoDelivery(q({ available: true, calculated: true }), true), 'calculated')
    // Раньше это давало «доставка и так бесплатна».
    assert.equal(promoDelivery(q({ available: true, calculated: false }), true), 'failed')
    // Раньше — «применится после выбора города», хотя город выбран.
    assert.equal(promoDelivery(q({ available: false, calculated: false }), true), 'failed')
  })
  it('поля нет (админка до 05.11) — как раньше, по available', () => {
    assert.equal(promoDelivery(q({ available: true }), true), 'calculated')
    assert.equal(promoDelivery(q({ available: false }), true), 'failed')
  })
})

describe('тексты промокода на трёх языках', () => {
  it('у каждой причины отказа есть текст', () => {
    for (const lang of ['ru', 'en', 'ar'] as const) {
      for (const r of PROMO_REASONS) assert.ok(CONTENT[lang].checkout.promoReasons[r].trim(), `${lang} ${r}`)
    }
  })
  it('«принят, скидка позже», «скидки не даёт» и «нажмите „Применить“» — на каждом языке', () => {
    for (const lang of ['ru', 'en', 'ar'] as const) {
      const t = CONTENT[lang]
      assert.ok(t.cart.promoLater.trim(), `${lang} promoLater`)
      assert.ok(t.checkout.promoNoGain.trim(), `${lang} promoNoGain`)
      assert.ok(t.checkout.promoPending.trim(), `${lang} promoPending`)
    }
  })
  it('E-20: витрина не рекламирует промокод, которого нет в админке', () => {
    const all = JSON.stringify(CONTENT)
    assert.doesNotMatch(all, /GLASS10|OWM20/)
    for (const lang of ['ru', 'en', 'ar'] as const) {
      assert.equal('promoBody' in CONTENT[lang].home, false, lang)
    }
  })
})

/**
 * Код отвергнут при создании заказа (`per_customer_limit_reached`): расчёт идёт
 * без почты и код пропускал, и рядом с «вы уже воспользовались этим промокодом»
 * стояли скидка и итог с ней (живая проверка П4, З-1).
 */
describe('quotePromo: итог, когда заказ отверг код', () => {
  it('отказа не было — в расчёт идёт применённый код', () => {
    assert.equal(quotePromo('QA150', undefined), 'QA150')
  })
  it('заказ отверг код с причиной или без неё — расчёт без кода: итог без скидки', () => {
    assert.equal(quotePromo('QA150', 'per_customer_limit_reached'), '')
    assert.equal(quotePromo('QA150', null), '')
  })
  it('тело расчёта после отказа — без промокода, то же, что после «Убрать»', () => {
    const form = { type: 'courier' as const, cityCode: 44, pvzCode: '' }
    const items = [{ slug: 'test-lash-mix', sku: 'TLM-11C', qty: 1 }]
    const refused = quoteBody({ items, promoCode: quotePromo('QA150', 'per_customer_limit_reached'), form, cityName: 'Москва' })
    assert.equal('promoCode' in JSON.parse(refused), false)
    assert.equal(refused, quoteBody({ items, promoCode: '', form, cityName: 'Москва' }))
  })
})

/**
 * Код набран в корзине, а «Применить» не нажато — и покупатель ушёл на
 * оформление (П4, З-4): раньше код пропадал молча. Теперь он применяется при
 * переходе, и что ответила админка, видно уже на оформлении.
 */
describe('promoToCarry: набранный в корзине код при переходе к оформлению', () => {
  it('набран новый код — применить его', () => {
    assert.equal(promoToCarry(' owm20 ', 'QA150'), 'owm20')
    assert.equal(promoToCarry('QA150', null), 'QA150')
  })
  it('поле пусто — ничего не менять: применённый код не снимается', () => {
    assert.equal(promoToCarry('', 'QA150'), null)
    assert.equal(promoToCarry('   ', null), null)
  })
  it('в поле тот же код (другой регистр) — уже применён, менять нечего', () => {
    assert.equal(promoToCarry('qa150', 'QA150'), null)
  })
  it('16 (ревью): действующий код переход не вытесняет — на заказ один промокод', () => {
    // QA150 применён и действует, в поле набран TEST20, нажато «Оформить» — QA150 остаётся.
    assert.equal(promoToCarry('TEST20', 'QA150', { kind: 'applied', code: 'QA150', discount: 129 }), null)
    assert.equal(promoToCarry('TEST20', 'QA150', { kind: 'freeLater' }), null)
    // Прежний отвергнут или ничего не даёт — переносим набранный, как раньше.
    assert.equal(promoToCarry('TEST20', 'NOPE', { kind: 'refused', reason: 'not_found' }), 'TEST20')
    assert.equal(promoToCarry('TEST20', 'QA150', { kind: 'noEffect' }), 'TEST20')
    assert.equal(promoToCarry('TEST20', null, { kind: 'none' }), 'TEST20')
  })
})

/**
 * «Применить» в корзине очищало поле, а пустое «Применить» снимает код: второй
 * клик, двойной клик или второй Enter молча снимали только что применённый
 * промокод (живая проверка П3, З-2). Теперь поле, как на оформлении, держит
 * применённый код.
 */
describe('promoApply: поле промокода после «Применить»', () => {
  it('после «Применить» в поле — применённый код, а не пустота', () => {
    assert.deepEqual(promoApply('qa150'), { promo: 'qa150', field: 'qa150' })
    assert.deepEqual(promoApply('  qa150 '), { promo: 'qa150', field: 'qa150' })
  })
  it('второй клик или второй Enter — тот же код: применённый не снимается', () => {
    const first = promoApply('qa150')
    const second = promoApply(first.field)
    assert.equal(second.promo, 'qa150')
    assert.deepEqual(promoApply(second.field), second)
  })
  it('поле стёрто покупателем — «Применить» снимает код', () => {
    assert.deepEqual(promoApply(''), { promo: null, field: '' })
    assert.deepEqual(promoApply('   '), { promo: null, field: '' })
  })
  it('в поле после «Применить» нет «набран, но не применён»: заказ не задерживается', () => {
    const { promo, field } = promoApply(' qa150')
    assert.equal(promoPending(field, promo ?? ''), false)
    assert.equal(promoToCarry(field, promo), null)
  })
})
