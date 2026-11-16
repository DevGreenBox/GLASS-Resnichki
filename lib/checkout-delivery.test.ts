/**
 * Доставка на оформлении: когда её считать и что писать в строке «Доставка».
 * Запуск: `pnpm test` (встроенный `node --test`, Node исполняет .ts сам).
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  PVZ_PAGE,
  orderDeliveryCell,
  priceNote,
  quoteForm,
  chargeOnButton,
  cityExample,
  cityField,
  cityLabel,
  cityProblem,
  citySearch,
  cityState,
  deliveryChoice,
  deliveryLine,
  deliveryReady,
  deliveryReasonOf,
  emptyPlace,
  filterPoints,
  foldTwins,
  notCyrillic,
  pickCity,
  placeIn,
  pvzState,
  pvzView,
  quoteBody,
  servedOnline,
  totalHasDelivery,
  totalNote,
  typeCity,
  type CityHints,
  type DeliveryForm,
} from './checkout-delivery.ts'
import { CONTENT } from './content.ts'

const items = [{ slug: 'test-lash-mix', sku: 'TLM-11C', qty: 1 }]
const courier = (cityCode: number | null): DeliveryForm => ({ type: 'courier', cityCode, pvzCode: '' })
const pvz = (cityCode: number | null, pvzCode = ''): DeliveryForm => ({ type: 'pvz', cityCode, pvzCode })
const hints = (q: string, items: CityHints['items'], failed = false, country = 'RU'): CityHints => ({
  q,
  country,
  items,
  failed,
})
const MOSCOW = { code: 44, name: 'Москва', region: 'Москва', district: null }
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

  it('9а+: язык страницы — в теле: ручка сверит позиции с каталогом этого языка', () => {
    assert.equal(JSON.parse(quoteBody({ items, promoCode: '', form: courier(null), cityName: '', lang: 'en' })).lang, 'en')
    // Без языка — как раньше: старая вкладка, ручка возьмёт русский.
    assert.equal(JSON.parse(body(courier(null), '')).lang, undefined)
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
    // «Другая страна» (пачка 10г, Т3) — только через менеджера.
    assert.equal(servedOnline('OTHER'), false)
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

  it('двойник по региону среди подсказок — в поле и район; без двойника — только регион', () => {
    const lub = { code: 1095, name: 'Октябрьский', region: 'Московская область', district: 'городской округ Люберцы' }
    const stu = { code: 1096, name: 'Октябрьский', region: 'Московская область', district: 'Ступинский район' }
    const bash = { code: 1094, name: 'Октябрьский', region: 'Башкортостан', district: 'городской округ Октябрьский' }
    const among = [bash, lub, stu]
    assert.equal(pickCity(emptyPlace('RU'), lub, among).input, 'Октябрьский · Московская область · г.о. Люберцы')
    assert.equal(pickCity(emptyPlace('RU'), stu, among).input, 'Октябрьский · Московская область · Ступинский район')
    assert.equal(pickCity(emptyPlace('RU'), bash, among).input, 'Октябрьский · Башкортостан')
    // Без списка подсказок (прежний вызов) — как раньше, с регионом.
    assert.equal(pickCity(emptyPlace('RU'), lub).input, 'Октябрьский · Московская область')
    // В расчёт по-прежнему название и код, без региона и района.
    assert.deepEqual(pickCity(emptyPlace('RU'), lub, among).city, { name: 'Октябрьский', code: 1095 })
  })

  it('в поле — подсказка с регионом, в расчёт — название и код без региона', () => {
    const p = pickCity(emptyPlace('RU'), { code: 1094, name: 'Октябрьский', region: 'Башкортостан' })
    assert.equal(p.input, 'Октябрьский · Башкортостан')
    assert.deepEqual(p.city, { name: 'Октябрьский', code: 1094 })
    assert.deepEqual(deliveryChoice(courier(p.city.code), p.city.name), {
      type: 'courier',
      city: 'Октябрьский',
      cityCode: 1094,
    })
  })
})

describe('cityLabel / citySearch — подсказка словами и что искать по полю', () => {
  it('название и регион; регион без нового смысла не повторяется', () => {
    assert.equal(cityLabel({ name: 'Октябрьский', region: 'Башкортостан' }), 'Октябрьский · Башкортостан')
    assert.equal(cityLabel(MOSCOW), 'Москва')
    assert.equal(cityLabel({ name: 'Ош', region: null }), 'Ош')
    assert.equal(cityLabel({ name: 'Ош', region: '  ' }), 'Ош')
  })

  it('подсказка с районом: «городской округ» короче, район-повтор названия не пишется', () => {
    assert.equal(
      cityLabel({ name: 'Октябрьский', region: 'Московская область', district: 'городской округ Люберцы' }),
      'Октябрьский · Московская область · г.о. Люберцы',
    )
    assert.equal(
      cityLabel({ name: 'Краснодарский', region: 'Краснодарский край', district: 'Ивановский сельсовет, Азовский район' }),
      'Краснодарский · Краснодарский край · Ивановский сельсовет, Азовский район',
    )
    // «Краснодар · Краснодарский край · г.о. Краснодар» — район ничего не различает.
    assert.equal(
      cityLabel({ name: 'Краснодар', region: 'Краснодарский край', district: 'городской округ Краснодар' }),
      'Краснодар · Краснодарский край',
    )
    assert.equal(cityLabel({ name: 'Москва', region: 'Москва', district: null }), 'Москва')
    assert.equal(cityLabel({ name: 'Ош', region: null, district: ' ' }), 'Ош')
    // Регион совпал с названием, а район есть — район остаётся.
    assert.equal(cityLabel({ name: 'Алматы', region: 'Алматы', district: 'Бостандыкский район' }), 'Алматы · Бостандыкский район')
  })

  it('cityField — регион всегда, район — только при двойнике по региону', () => {
    const a = { name: 'Краснодарский', region: 'Краснодарский край', district: 'Ейский район' }
    const b = { name: 'краснодарский', region: 'Краснодарский Край', district: 'Брюховецкий район' }
    const other = { name: 'Краснодар', region: 'Краснодарский край', district: 'городской округ Краснодар' }
    assert.equal(cityField(a, [a, b, other]), 'Краснодарский · Краснодарский край · Ейский район')
    assert.equal(cityField(other, [a, b, other]), 'Краснодар · Краснодарский край')
    assert.equal(cityField(a, [a, other]), 'Краснодарский · Краснодарский край')
    assert.equal(cityField(a, []), 'Краснодарский · Краснодарский край')
  })

  it('после выбора с регионом ищем по названию: стёртая буква региона снова даёт подсказки города', () => {
    assert.equal(citySearch('Октябрьский · Башкортоста'), 'Октябрьский')
    assert.equal(citySearch('Октябрьский ·'), 'Октябрьский')
    assert.equal(citySearch('Октябрьский · Московская область · г.о. Люберц'), 'Октябрьский')
    assert.equal(citySearch(' Мос '), 'Мос')
    assert.equal(citySearch(''), '')
  })
})

describe('foldTwins — двойники в подсказках', () => {
  const KRD = { code: 435, name: 'Краснодар', region: 'Краснодарский край' }
  const twinA = { code: 18501, name: 'Краснодарский', region: 'Краснодарский край' }
  const twinB = { code: 18502, name: 'Краснодарский', region: 'Краснодарский край' }

  it('одинаковые название и регион без района — одна строка, первая: различить их покупателю нечем', () => {
    assert.deepEqual(foldTwins([KRD, twinA, twinB]), [KRD, twinA])
  })

  it('регистр, «ё» и пробелы по краям двойников не различают', () => {
    const twinC = { code: 18503, name: 'краснодарский ', region: 'Краснодарский Край' }
    assert.deepEqual(foldTwins([twinA, twinC]), [twinA])
    assert.deepEqual(foldTwins([{ code: 1, name: 'Ёлкино', region: 'Р' }, { code: 2, name: 'Елкино', region: 'Р' }]).length, 1)
  })

  it('одноимённые города разных регионов различает регион — остаются оба, порядок СДЭК не меняется', () => {
    const oct = [
      { code: 1094, name: 'Октябрьский', region: 'Башкортостан' },
      KRD,
      { code: 1095, name: 'Октябрьский', region: 'Московская область' },
    ]
    assert.deepEqual(foldTwins(oct), oct)
  })

  it('одно название и регион, но разные районы — разные города: остаются оба', () => {
    const ey = { code: 18501, name: 'Краснодарский', region: 'Краснодарский край', district: 'Ейский район' }
    const br = { code: 18503, name: 'Краснодарский', region: 'Краснодарский край', district: 'Брюховецкий район' }
    assert.deepEqual(foldTwins([KRD, ey, br]), [KRD, ey, br])
  })

  it('совпали название, регион и район — одна строка; регистр и «ё» района не различают', () => {
    const ey = { code: 18501, name: 'Краснодарский', region: 'Краснодарский край', district: 'Ейский район' }
    const ey2 = { code: 18502, name: 'Краснодарский', region: 'Краснодарский край', district: 'ейский район ' }
    assert.deepEqual(foldTwins([ey, ey2]), [ey])
    // Района нет у обоих — двойники, как и до района.
    const n1 = { code: 1, name: 'Ош', region: 'Ошская область', district: null }
    const n2 = { code: 2, name: 'Ош', region: 'Ошская область', district: null }
    assert.deepEqual(foldTwins([n1, n2]), [n1])
    // У одного район есть, у другого нет — это не полное совпадение: остаются оба.
    const n3 = { code: 3, name: 'Ош', region: 'Ошская область', district: 'Карасуйский район' }
    assert.deepEqual(foldTwins([n1, n3]), [n1, n3])
  })

  it('без региона двойники — тоже двойники', () => {
    assert.deepEqual(foldTwins([{ code: 1, name: 'Ош', region: null }, { code: 2, name: 'Ош', region: null }]), [
      { code: 1, name: 'Ош', region: null },
    ])
  })
})

describe('cityExample — пример города в стране покупателя', () => {
  it('столица или главный город страны, по-русски', () => {
    assert.equal(cityExample('RU'), 'Москва')
    assert.equal(cityExample('BY'), 'Минск')
    assert.equal(cityExample('KZ'), 'Алматы')
    assert.equal(cityExample('AM'), 'Ереван')
    assert.equal(cityExample('KG'), 'Бишкек')
  })

  it('пример всегда по-русски — так СДЭК и ищет', () => {
    for (const code of ['RU', 'BY', 'KZ', 'AM', 'KG']) assert.equal(notCyrillic(cityExample(code)), false, code)
  })

  it('страна без поля «Город» — пример России, а не пусто', () => {
    assert.equal(cityExample('AE'), 'Москва')
    assert.equal(cityExample(''), 'Москва')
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

describe('пункты выдачи с постаматами (тариф 368 у админки с 04.11)', () => {
  it('в городе одни постаматы — есть из чего выбрать, а не «пунктов нет»', () => {
    const lockers = [
      { code: 'MSK1081', name: 'Постамат', address: 'Москва, Тверская, 1', workTime: null, kind: 'postamat' as const, metro: null },
    ]
    assert.equal(pvzState({ cityCode: 44, pvzCode: '', loaded: { city: 44, points: lockers, failed: false } }), 'pick')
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

describe('deliveryLine — расчёт не сделан не значит «бесплатно» (поиск тупиков, Н13)', () => {
  const stub = (patch: { free?: boolean; available?: boolean; calculated?: boolean; total?: number }) => ({
    deliveryTotal: patch.total ?? 0,
    delivery: { free: patch.free ?? false, cost: patch.total ?? 0, available: patch.available ?? true, calculated: patch.calculated },
  })

  it('не считали (модуль СДЭК выключен: 0 ₽, available, calculated: false) — не «бесплатно»', () => {
    const line = deliveryLine(courier(44), stub({ calculated: false }))
    assert.deepEqual(line, { kind: 'unknown' })
    assert.equal(totalHasDelivery(line), false)
    assert.equal(chargeOnButton(line), false)
  })
  it('бесплатность по порогу или промокоду от расчёта не зависит (docs/21 §2)', () => {
    assert.deepEqual(deliveryLine(courier(44), stub({ free: true, calculated: false })), { kind: 'free' })
  })
  it('посчитали ноль (самовывоз, тариф 0) — бесплатно', () => {
    assert.deepEqual(deliveryLine(pvz(44, 'MSK1'), stub({ calculated: true })), { kind: 'free' })
  })
  it('посчитали сумму — сумма', () => {
    assert.deepEqual(deliveryLine(courier(44), stub({ calculated: true, total: 350 })), { kind: 'cost', amount: 350 })
  })
  it('СДЭК не ответил (available: false) — как раньше, и при free', () => {
    assert.deepEqual(deliveryLine(courier(44), stub({ available: false, calculated: false })), { kind: 'unknown' })
    assert.deepEqual(deliveryLine(courier(44), stub({ available: false, free: true, calculated: false })), { kind: 'unknown' })
  })
  it('поля нет — админка старее 05.11: судим, как раньше, по available', () => {
    assert.deepEqual(deliveryLine(courier(44), stub({})), { kind: 'free' })
  })
})

describe('16: deliveryReasonOf / deliveryLine — почему доставку не посчитали (delivery.reason)', () => {
  const failed = (reason?: 'package_limit' | 'upstream') => ({
    deliveryTotal: 0,
    delivery: { free: false, cost: 0, available: false, calculated: false, ...(reason ? { reason } : {}) },
  })
  it('из ответа админки — только две причины договора; остальное и старая админка — без причины', () => {
    assert.equal(deliveryReasonOf('package_limit'), 'package_limit')
    assert.equal(deliveryReasonOf('upstream'), 'upstream')
    for (const raw of [undefined, null, '', 'PACKAGE_LIMIT', 'weight', 5, {}]) assert.equal(deliveryReasonOf(raw), null)
  })
  it('посылка не проходит по весу или размеру — строка знает причину', () => {
    assert.deepEqual(deliveryLine(courier(44), failed('package_limit')), { kind: 'unknown', reason: 'package_limit' })
    assert.equal(totalHasDelivery(deliveryLine(courier(44), failed('package_limit'))), false)
  })
  it('другой сбой СДЭК и старая админка без поля — прежняя строка', () => {
    assert.deepEqual(deliveryLine(courier(44), failed('upstream')), { kind: 'unknown', reason: 'upstream' })
    assert.deepEqual(deliveryLine(courier(44), failed()), { kind: 'unknown' })
  })
  it('тексты: посылка слишком большая и прежний — на каждом языке', () => {
    for (const lang of ['ru', 'en', 'ar'] as const) {
      assert.ok(CONTENT[lang].checkout.deliveryTooBig.trim(), lang)
      assert.notEqual(CONTENT[lang].checkout.deliveryTooBig, CONTENT[lang].checkout.deliveryUnknown, lang)
    }
  })
  it('причина при удавшемся расчёте не в счёт', () => {
    const ok = { deliveryTotal: 350, delivery: { free: false, cost: 350, available: true, calculated: true, reason: 'package_limit' as const } }
    assert.deepEqual(deliveryLine(courier(44), ok), { kind: 'cost', amount: 350 })
  })
})

describe('orderDeliveryCell — строка «Доставка» на странице заказа', () => {
  it('ноль у заказа по договорённости — не «бесплатно»: стоимость согласует менеджер', () => {
    assert.equal(orderDeliveryCell(0, { arranged: true }), 'manager')
  })
  it('сумма по договорённости — сумма', () => {
    assert.equal(orderDeliveryCell(1500, { arranged: true }), 'cost')
  })
  it('обычный заказ: ноль — бесплатно, сумма — сумма', () => {
    assert.equal(orderDeliveryCell(0, {}), 'free')
    assert.equal(orderDeliveryCell(350, {}), 'cost')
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

/**
 * Кнопка оформления называет сумму списания (цены не в рублях). До выбора
 * города она называла итог без доставки — «Перейти к оплате · 1 290 ₽», а
 * спишут 1 640 ₽ (живая проверка П3, З-4).
 */
describe('chargeOnButton — сумма на кнопке оформления', () => {
  it('доставка посчитана или бесплатна — сумма на кнопке', () => {
    assert.equal(chargeOnButton({ kind: 'cost', amount: 350 }), true)
    assert.equal(chargeOnButton({ kind: 'free' }), true)
  })
  it('до выбора города и пункта, пока считается и когда не посчиталась — без суммы', () => {
    assert.equal(chargeOnButton({ kind: 'city' }), false)
    assert.equal(chargeOnButton({ kind: 'pvz' }), false)
    assert.equal(chargeOnButton({ kind: 'pending' }), false)
    assert.equal(chargeOnButton({ kind: 'unknown' }), false)
  })
  it('сценарий П3: Москва ещё не выбрана — без суммы, выбрана и посчитана — с суммой', () => {
    assert.equal(chargeOnButton(deliveryLine(courier(null), quote(0))), false)
    assert.equal(chargeOnButton(deliveryLine(courier(44), null)), false)
    assert.equal(chargeOnButton(deliveryLine(courier(44), quote(350))), true)
  })
})

/**
 * Подпись под итогом корзины и оформления. В страну «через менеджера» (ОАЭ,
 * Испания…) стояло «Банк спишет рубли…», хотя онлайн-оплаты туда нет (П3, З-1).
 */
describe('totalNote — подпись под итогом по стране', () => {
  it('страна через менеджера — «согласует менеджер», а не «банк спишет рубли», в любой валюте', () => {
    for (const code of ['AE', 'ES', 'TR', 'UZ', 'AZ', 'TJ']) {
      assert.equal(totalNote(code, true), 'manager', code)
      assert.equal(totalNote(code, false), 'manager', code)
    }
  })
  it('страна на сайте, цены не в рублях — «банк спишет рубли»', () => {
    for (const code of ['RU', 'BY', 'KZ', 'AM', 'KG']) assert.equal(totalNote(code, true), 'bank', code)
  })
  it('страна на сайте, цены в рублях — подписи нет', () => {
    assert.equal(totalNote('RU', false), null)
  })
  it('«согласует менеджер» — на каждом языке и без обещания списания', () => {
    for (const lang of ['ru', 'en', 'ar'] as const) {
      const note = CONTENT[lang].checkout.managerNote
      assert.ok(note.trim(), lang)
      assert.notEqual(note, CONTENT[lang].checkout.currencyNote, lang)
    }
    assert.doesNotMatch(CONTENT.ru.checkout.managerNote, /рубл|спишет|банк/i)
    assert.doesNotMatch(CONTENT.en.checkout.managerNote, /roubl|charge|bank/i)
  })
})

describe('filterPoints — поиск пункта выдачи по строке', () => {
  const P = [
    { code: 'MSK101', name: 'На Братиславской', address: '109451, Россия, Москва, ул. Братиславская, 14' },
    { code: 'MSK202', name: 'Марьино', address: '109469, Россия, Москва, ул. Маршала Кожедуба, 3' },
    { code: 'MSK303', name: 'Ёлки', address: '125009, Россия, Москва, Тверская ул., 7, стр. 2' },
  ]
  const M = [
    { code: 'MSK404', name: 'Москва, Люблино', address: '109386, Россия, Москва, ул. Перерва, 43', metro: 'Братиславская, выход №5' },
    { code: 'MSK505', name: 'Москва, Тверская', address: '125009, Россия, Москва, Тверская ул., 9', metro: 'Охотный Ряд' },
    { code: 'MSK606', name: 'Москва, Арбат', address: '119002, Россия, Москва, ул. Арбат, 1', metro: null },
  ]
  const byMetro = (q: string) => filterPoints(M, q).map((p) => p.code)
  const codes = (q: string) => filterPoints(P, q).map((p) => p.code)

  it('пустая строка — все пункты по порядку', () => {
    assert.deepEqual(codes(''), ['MSK101', 'MSK202', 'MSK303'])
    assert.deepEqual(codes('   '), ['MSK101', 'MSK202', 'MSK303'])
  })

  it('по улице, индексу, названию пункта (там бывает метро) и коду; регистр не важен', () => {
    assert.deepEqual(codes('братиславская'), ['MSK101'])
    assert.deepEqual(codes('109469'), ['MSK202'])
    assert.deepEqual(codes('МАРЬИНО'), ['MSK202'])
    assert.deepEqual(codes('msk303'), ['MSK303'])
  })

  it('все слова, в любом порядке, знаки препинания и «ё» не мешают', () => {
    assert.deepEqual(codes('14 братиславская'), ['MSK101'])
    assert.deepEqual(codes('ул. Тверская, 7'), ['MSK303'])
    assert.deepEqual(codes('елки'), ['MSK303'])
    assert.deepEqual(codes('братиславская 7'), [])
  })

  it('ничего не подошло — пусто, а не все', () => {
    assert.deepEqual(codes('Ленина'), [])
  })

  it('по метро пункта (поле metro админки): станция, выход, слова вперемешку с адресом', () => {
    assert.deepEqual(byMetro('братиславская'), ['MSK404'])
    assert.deepEqual(byMetro('братиславская выход 5'), ['MSK404'])
    assert.deepEqual(byMetro('перерва братиславская'), ['MSK404'])
    assert.deepEqual(byMetro('охотный'), ['MSK505'])
    assert.deepEqual(byMetro('охотный выход'), [])
    // Метро нет — ищется, как прежде, по адресу.
    assert.deepEqual(byMetro('арбат'), ['MSK606'])
  })
})

describe('pvzView — что видно в списке пунктов', () => {
  const many = Array.from({ length: 512 }, (_, i) => ({
    code: `P${i}`,
    name: `Пункт ${i}`,
    address: `Москва, ул. ${i % 2 ? 'Тверская' : 'Арбат'}, ${i}`,
  }))

  it('сначала одна страница, остальное — «показать ещё»', () => {
    const v = pvzView({ points: many, query: '', shown: PVZ_PAGE, chosen: '' })
    assert.equal(v.list.length, PVZ_PAGE)
    assert.equal(v.found, 512)
    assert.equal(v.rest, 512 - PVZ_PAGE)
    assert.equal(v.list[0].code, 'P0')
  })

  it('«показать ещё» прибавляет, до конца списка', () => {
    assert.equal(pvzView({ points: many, query: '', shown: PVZ_PAGE * 2, chosen: '' }).list.length, PVZ_PAGE * 2)
    const all = pvzView({ points: many, query: '', shown: 600, chosen: '' })
    assert.equal(all.list.length, 512)
    assert.equal(all.rest, 0)
  })

  it('поиск считает и режет найденное, а не весь город', () => {
    const v = pvzView({ points: many, query: 'тверская', shown: PVZ_PAGE, chosen: '' })
    assert.equal(v.found, 256)
    assert.equal(v.rest, 256 - PVZ_PAGE)
    assert.ok(v.list.every((p) => p.address.includes('Тверская')))
  })

  it('выбранный пункт виден всегда — первым, если предел или поиск его скрыли', () => {
    const far = pvzView({ points: many, query: '', shown: PVZ_PAGE, chosen: 'P400' })
    assert.equal(far.list[0].code, 'P400')
    assert.equal(far.list.length, PVZ_PAGE + 1)
    assert.equal(far.rest, 512 - PVZ_PAGE)
    const hidden = pvzView({ points: many, query: 'арбат, 2', shown: PVZ_PAGE, chosen: 'P1' })
    assert.equal(hidden.list[0].code, 'P1')
    // Виден на своём месте — не дублируется и не переезжает.
    const near = pvzView({ points: many, query: '', shown: PVZ_PAGE, chosen: 'P3' })
    assert.equal(near.list.length, PVZ_PAGE)
    assert.equal(near.list[3].code, 'P3')
  })

  it('выбора нет или он не из этого города — ничего не прибавляется', () => {
    assert.equal(pvzView({ points: many, query: '', shown: PVZ_PAGE, chosen: 'NOPE' }).list.length, PVZ_PAGE)
  })
})

describe('priceNote: что написать под ценой на карточке товара (сквозная проверка сдачи, Н-3)', () => {
  const rates = { USD: { value: 82.1386, date: '2026-11-07', source: 'cbr' as const }, EUR: { value: 95, date: '2026-11-07', source: 'manual' as const } }

  it('страна на сайте, цена не в рублях: курс и рубли к списанию', () => {
    assert.deepEqual(priceNote('KZ', 'USD', rates), { rate: 'cbr', rub: 'charge', manager: false })
    assert.deepEqual(priceNote('RU', 'EUR', rates), { rate: 'manual', rub: 'charge', manager: false })
  })
  it('курса в админке нет: подпись «ориентировочно»', () => {
    assert.deepEqual(priceNote('KZ', 'AED', rates), { rate: 'rough', rub: 'charge', manager: false })
  })
  it('«Другая страна» и страны без оформления на сайте: не «оплата в рублях», а менеджер', () => {
    assert.deepEqual(priceNote('OTHER', 'USD', rates), { rate: 'cbr', rub: 'list', manager: true })
    assert.deepEqual(priceNote('AE', 'AED', rates), { rate: 'rough', rub: 'list', manager: true })
  })
  it('цена в рублях: ни курса, ни второй суммы; менеджер — там, где он оформляет заказ', () => {
    assert.deepEqual(priceNote('RU', 'RUB', rates), { rate: null, rub: null, manager: false })
    assert.deepEqual(priceNote('OTHER', 'RUB', rates), { rate: null, rub: null, manager: true })
  })
})

describe('quoteForm: заявка менеджеру доставку не считает (поиск тупиков 09.11)', () => {
  const form = { type: 'courier' as const, cityCode: 44, pvzCode: '' }
  it('заказ на сайте — как есть', () => {
    assert.deepEqual(quoteForm(form, false), form)
  })
  it('через менеджера — без города: в «Итого» нет доставки, которой не считали', () => {
    const f = quoteForm(form, true)
    assert.equal(f.cityCode, null)
    assert.deepEqual(deliveryLine(f, { delivery: { free: false, cost: 400, available: false }, deliveryTotal: 400 }), { kind: 'city' })
    assert.equal(totalHasDelivery(deliveryLine(f, null)), false)
    assert.equal(deliveryChoice(f, 'Москва'), null)
  })
})
