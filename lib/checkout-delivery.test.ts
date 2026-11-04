/**
 * Доставка на оформлении: когда её считать и что писать в строке «Доставка».
 * Запуск: `pnpm test` (встроенный `node --test`, Node исполняет .ts сам).
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  cityProblem,
  cityState,
  deliveryChoice,
  deliveryLine,
  deliveryReady,
  emptyPlace,
  notCyrillic,
  pickCity,
  placeIn,
  pvzState,
  quoteBody,
  servedOnline,
  totalHasDelivery,
  typeCity,
  type CityHints,
  type DeliveryForm,
} from './checkout-delivery.ts'

const items = [{ slug: 'test-lash-mix', sku: 'TLM-11C', qty: 1 }]
const courier = (cityCode: number | null): DeliveryForm => ({ type: 'courier', cityCode, pvzCode: '' })
const pvz = (cityCode: number | null, pvzCode = ''): DeliveryForm => ({ type: 'pvz', cityCode, pvzCode })
const hints = (q: string, items: CityHints['items'], failed = false, country = 'RU'): CityHints => ({
  q,
  country,
  items,
  failed,
})
const MOSCOW = { code: 44, name: 'Москва', region: 'Москва' }
const quote = (deliveryTotal: number, available = true) => ({
  deliveryTotal,
  delivery: { free: deliveryTotal === 0, cost: deliveryTotal, available },
})

describe('deliveryReady — когда доставку можно отдавать в расчёт', () => {
  it('без кода города доставки нет, сколько бы букв ни было в поле', () => {
    assert.equal(deliveryReady(courier(null)), false)
    assert.equal(deliveryReady(pvz(null, 'MSK1')), false)
  })

  it('курьеру достаточно города из подсказки', () => {
    assert.equal(deliveryReady(courier(44)), true)
  })

  it('пункту выдачи нужен ещё и сам пункт', () => {
    assert.equal(deliveryReady(pvz(44)), false)
    assert.equal(deliveryReady(pvz(44, 'MSK1')), true)
  })
})

describe('deliveryChoice — что уходит в расчёт и в заказ', () => {
  it('пока город не выбран из списка — ничего', () => {
    assert.equal(deliveryChoice(courier(null), 'Москв'), null)
  })

  it('выбранный город уходит с кодом, пункт — только для ПВЗ', () => {
    assert.deepEqual(deliveryChoice(courier(44), ' Москва '), { type: 'courier', city: 'Москва', cityCode: 44 })
    assert.deepEqual(deliveryChoice(pvz(44, 'MSK1'), 'Москва'), {
      type: 'pvz',
      city: 'Москва',
      cityCode: 44,
      pvzCode: 'MSK1',
    })
  })
})

describe('quoteBody — тело расчёта и его ключ', () => {
  const body = (form: DeliveryForm, cityName: string, promoCode = '') =>
    quoteBody({ items, promoCode, form, cityName })

  it('пока покупатель печатает город, тело не меняется — расчёт не уходит на каждую букву', () => {
    const typed = ['М', 'Мо', 'Мос', 'Москв', 'Москва'].map((name) => body(courier(null), name))
    assert.equal(new Set(typed).size, 1)
    assert.equal(JSON.parse(typed[0]).delivery, undefined)
  })

  it('выбор из подсказки добавляет доставку с кодом города', () => {
    const parsed = JSON.parse(body(courier(44), 'Москва'))
    assert.deepEqual(parsed.delivery, { type: 'courier', city: 'Москва', cityCode: 44 })
  })

  it('правка текста после выбора сбрасывает код — доставка уходит из расчёта', () => {
    assert.equal(body(courier(null), 'Москвa'), body(courier(null), ''))
  })

  it('ПВЗ без пункта считается без доставки', () => {
    assert.equal(JSON.parse(body(pvz(44), 'Москва')).delivery, undefined)
  })

  it('промокод — только непустой', () => {
    assert.equal(JSON.parse(body(courier(null), '')).promoCode, undefined)
    assert.equal(JSON.parse(body(courier(null), '', 'GLASS10')).promoCode, 'GLASS10')
  })
})

describe('cityState — что сейчас с полем «Город»', () => {
  const state = (query: string, h: CityHints, cityCode: number | null = null, country = 'RU') =>
    cityState({ query, country, cityCode, hints: h })
  const none = hints('', [])

  it('выбран из подсказки', () => {
    assert.equal(state('Москва', none, 44), 'chosen')
  })

  it('пусто, одна буква или ответа на этот текст ещё нет — печатает', () => {
    assert.equal(state('', none), 'typing')
    assert.equal(state('  ', none), 'typing')
    assert.equal(state('М', none), 'typing')
    assert.equal(state('Мос', hints('Мо', [MOSCOW])), 'typing')
  })

  it('ответ для другой страны к делу не относится', () => {
    assert.equal(state('Мос', hints('Мос', [MOSCOW], false, 'BY')), 'typing')
  })

  it('подсказки пришли — осталось выбрать', () => {
    assert.equal(state(' Мос ', hints('Мос', [MOSCOW])), 'pick')
  })

  it('пустой ответ — у СДЭК такого города нет', () => {
    assert.equal(state('Мсква', hints('Мсква', [])), 'none')
  })

  it('упавший запрос — не «города нет»', () => {
    assert.equal(state('Мос', hints('Мос', [], true)), 'failed')
  })
})

describe('servedOnline — оформляем ли заказ в стране на сайте', () => {
  it('Россия и ЕАЭС — да: туда СДЭК возит тарифами «Посылка»', () => {
    for (const code of ['RU', 'BY', 'KZ', 'AM', 'KG']) assert.equal(servedOnline(code), true, code)
  })

  it('Узбекистан, Азербайджан, Таджикистан — нет: в списке витрины это СДЭК, но тарифа «Посылка» туда нет', () => {
    for (const code of ['UZ', 'AZ', 'TJ']) assert.equal(servedOnline(code), false, code)
  })

  it('страны вне СДЭК — нет: почтового способа у магазина нет', () => {
    for (const code of ['ES', 'TR', 'AE']) assert.equal(servedOnline(code), false, code)
  })

  it('пустой, чужой и написанный строчными код — нет', () => {
    for (const code of ['', 'US', 'ru', ' RU']) assert.equal(servedOnline(code), false, JSON.stringify(code))
  })
})

describe('placeIn — город, текст поля и пункт живут в своей стране', () => {
  const moscow = pickCity({ ...emptyPlace('RU'), pvzCode: 'MSK1' }, MOSCOW)
  const chosen = { ...moscow, pvzCode: 'P44-2' }

  it('та же страна — выбор остаётся как был', () => {
    assert.equal(placeIn(chosen, 'RU'), chosen)
  })

  it('смена страны сбрасывает город, текст поля и пункт выдачи', () => {
    assert.deepEqual(placeIn(chosen, 'ES'), emptyPlace('ES'))
    assert.deepEqual(placeIn(chosen, 'BY'), { country: 'BY', input: '', city: { name: '', code: null }, pvzCode: '' })
  })

  it('после сброса расчёт уходит без доставки — прежняя цена города не остаётся', () => {
    const before = quoteBody({ items, promoCode: '', form: courier(chosen.city.code), cityName: chosen.city.name })
    const reset = placeIn(chosen, 'ES')
    const after = quoteBody({ items, promoCode: '', form: courier(reset.city.code), cityName: reset.city.name })
    assert.notEqual(after, before)
    assert.equal(JSON.parse(after).delivery, undefined)
  })
})

describe('typeCity / pickCity — правка поля и выбор подсказки', () => {
  it('выбор подсказки ставит название и код, пункт прежнего города снимается', () => {
    const p = pickCity({ ...emptyPlace('RU'), input: 'Мос', pvzCode: 'P137-1' }, MOSCOW)
    assert.deepEqual(p, { country: 'RU', input: 'Москва', city: { name: 'Москва', code: 44 }, pvzCode: '' })
  })

  it('любая правка текста снимает выбранный город и пункт', () => {
    const p = typeCity({ ...pickCity(emptyPlace('RU'), MOSCOW), pvzCode: 'P44-2' }, 'Москвa')
    assert.deepEqual(p, { country: 'RU', input: 'Москвa', city: { name: 'Москвa', code: null }, pvzCode: '' })
  })
})

describe('notCyrillic — город написан не по-русски', () => {
  it('латиница и арабская вязь — да', () => {
    assert.equal(notCyrillic('Moscow'), true)
    assert.equal(notCyrillic('Almaty '), true)
    assert.equal(notCyrillic('موسكو'), true)
  })

  it('кириллица, в том числе вперемешку, — нет', () => {
    assert.equal(notCyrillic('Алматы'), false)
    assert.equal(notCyrillic('Ош'), false)
    assert.equal(notCyrillic('Mосква'), false)
  })

  it('без букв — нет: подсказывать про язык не о чем', () => {
    assert.equal(notCyrillic(''), false)
    assert.equal(notCyrillic('12 3'), false)
  })
})

describe('cityProblem — что писать под полем «Город»', () => {
  it('выбранный город ошибкой не считается', () => {
    assert.equal(cityProblem('chosen'), null)
  })

  it('вписанный руками город — «выберите из списка», после ухода из поля или отправки', () => {
    assert.deepEqual(cityProblem('typing'), { text: 'badCity', now: false })
    assert.deepEqual(cityProblem('pick'), { text: 'badCity', now: false })
  })

  it('«такого города нет» и «список не загрузился» — сразу, это ответ на ввод', () => {
    assert.deepEqual(cityProblem('none', 'Мсква'), { text: 'cityEmpty', now: true })
    assert.deepEqual(cityProblem('failed', 'Мос'), { text: 'cityFailed', now: true })
  })

  it('латиницу СДЭК не находит — просим написать по-русски, а не «такого города нет»', () => {
    assert.deepEqual(cityProblem('none', 'Moscow'), { text: 'cityLatin', now: true })
    // Упавший запрос остаётся упавшим: про язык там сказать нечего.
    assert.deepEqual(cityProblem('failed', 'Moscow'), { text: 'cityFailed', now: true })
  })
})

describe('pvzState — блок «Пункт выдачи»', () => {
  const loaded = (city: number, points: unknown[], failed = false) => ({ city, points, failed })
  const P = [{ code: 'P44-1' }]

  it('без города из списка — сначала город', () => {
    assert.equal(pvzState({ cityCode: null, pvzCode: '', loaded: loaded(44, P) }), 'city')
  })

  it('пункты этого города ещё не пришли — грузим, ответ по прежнему городу не в счёт', () => {
    assert.equal(pvzState({ cityCode: 44, pvzCode: '', loaded: null }), 'loading')
    assert.equal(pvzState({ cityCode: 44, pvzCode: '', loaded: loaded(137, P) }), 'loading')
  })

  it('не загрузились и пустой список — разные вещи', () => {
    assert.equal(pvzState({ cityCode: 44, pvzCode: '', loaded: loaded(44, [], true) }), 'failed')
    assert.equal(pvzState({ cityCode: 1094, pvzCode: '', loaded: loaded(1094, []) }), 'empty')
  })

  it('есть из чего выбрать — выбирайте; выбран — готово', () => {
    assert.equal(pvzState({ cityCode: 44, pvzCode: '', loaded: loaded(44, P) }), 'pick')
    assert.equal(pvzState({ cityCode: 44, pvzCode: 'P44-1', loaded: loaded(44, P) }), 'chosen')
  })
})

describe('deliveryLine — строка «Доставка»', () => {
  it('без города из списка — ни цены, ни ошибки, даже если старый расчёт её содержал', () => {
    assert.deepEqual(deliveryLine(courier(null), quote(350)), { kind: 'city' })
    assert.deepEqual(deliveryLine(courier(null), quote(0, false)), { kind: 'city' })
    assert.deepEqual(deliveryLine(pvz(null), null), { kind: 'city' })
  })

  it('город есть, пункта нет — просим пункт', () => {
    assert.deepEqual(deliveryLine(pvz(44), quote(350)), { kind: 'pvz' })
  })

  it('доставка определена, расчёта на неё ещё нет — считаем', () => {
    assert.deepEqual(deliveryLine(courier(44), null), { kind: 'pending' })
  })

  it('расчёт пришёл', () => {
    assert.deepEqual(deliveryLine(courier(44), quote(350)), { kind: 'cost', amount: 350 })
    assert.deepEqual(deliveryLine(pvz(44, 'MSK1'), quote(0)), { kind: 'free' })
    assert.deepEqual(deliveryLine(courier(44), quote(0, false)), { kind: 'unknown' })
  })
})

describe('totalHasDelivery — подпись «Итого»', () => {
  it('доставка в итоге, только когда она посчитана или считается', () => {
    assert.equal(totalHasDelivery({ kind: 'cost', amount: 350 }), true)
    assert.equal(totalHasDelivery({ kind: 'free' }), true)
    assert.equal(totalHasDelivery({ kind: 'pending' }), true)
    assert.equal(totalHasDelivery({ kind: 'city' }), false)
    assert.equal(totalHasDelivery({ kind: 'pvz' }), false)
    assert.equal(totalHasDelivery({ kind: 'unknown' }), false)
  })
})
