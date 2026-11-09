/**
 * Пустое из админки на витрине не печатается (пачка 8б): ни «Изгиб —», ни
 * «микс 8–14 мм · —», ни «— ОПИСАНИЕ —» в карточке и в разметке для
 * поисковиков, ни «, изгиб —» в строке заказа. Запуск: `pnpm test`.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { UNSET, curlsOf, dropBlanks, isSet, knownValues, lineName, productLd, variantLabel, type Product } from './catalog.ts'

const product = (over: Partial<Product> = {}): Product => ({
  id: 'dune-cocoa',
  slug: 'dune-cocoa',
  name: { ru: 'DUNE COCOA', en: 'DUNE COCOA', ar: 'DUNE COCOA' },
  summary: { ru: '6 трендовых эффектов', en: '', ar: '' },
  description: { ru: '', en: '', ar: '' },
  category: 'lashes',
  price: 990,
  images: [],
  variants: [{ sku: 'GLASS-DUNE-COCOA', length: 'микс 8–14 мм', curl: UNSET, inStock: true }],
  rank: 0,
  ...over,
})

describe('isSet: указано ли значение длины или изгиба', () => {
  it('«—» и пустое — не указано', () => {
    assert.equal(isSet(UNSET), false)
    assert.equal(isSet(''), false)
    assert.equal(isSet('  —  '), false)
  })
  it('значение — указано', () => {
    assert.equal(isSet('C'), true)
    assert.equal(isSet('микс 8–14 мм'), true)
  })
})

describe('knownValues: значения фильтра из адреса — только те, что есть в каталоге (З-4)', () => {
  const options = ['микс 8–14 мм', 'микс 10–14 мм']

  it('старая ссылка с длинами, которых нет в продаже: остаётся то, что есть', () => {
    assert.deepEqual(knownValues('микс 8–14 мм,микс 8–13 мм,микс 10–18 мм', options), ['микс 8–14 мм'])
  })

  it('ни одной существующей — фильтра нет, а не «Ничего не нашлось»', () => {
    assert.deepEqual(knownValues('8 мм,11 мм', options), [])
  })

  it('пусто и нет параметра — пусто', () => {
    assert.deepEqual(knownValues('', options), [])
    assert.deepEqual(knownValues(null, options), [])
  })

  it('порядок — как в адресе, повторов нет', () => {
    assert.deepEqual(knownValues('микс 10–14 мм,микс 8–14 мм,микс 10–14 мм', options), ['микс 10–14 мм', 'микс 8–14 мм'])
  })
})

describe('curlsOf: изгибы, которые указаны в админке (З-3)', () => {
  const withCurls = (...curls: string[]): Product[] =>
    curls.map((curl, i) => ({
      id: `p${i}`,
      slug: `p${i}`,
      name: { ru: '', en: '', ar: '' },
      summary: { ru: '', en: '', ar: '' },
      description: { ru: '', en: '', ar: '' },
      category: 'lashes',
      price: 1,
      images: [],
      rank: i,
      variants: [{ sku: `s${i}`, length: UNSET, curl, inStock: true }],
    }))

  it('у всех вариантов прочерк — изгибов нет, подбор и подсказка о них молчат', () => {
    assert.deepEqual(curlsOf(withCurls(UNSET, UNSET, '')), [])
  })

  it('заполнили в админке — появились сами, по порядку и без повторов', () => {
    assert.deepEqual(curlsOf(withCurls('D', UNSET, 'C', 'D')), ['C', 'D'])
  })
})

describe('variantLabel: подпись варианта без неуказанных частей', () => {
  it('длина и изгиб — через «·»', () => {
    assert.equal(variantLabel('11 мм', 'C'), '11 мм · C')
  })
  it('изгиба нет — только длина, без «· —»', () => {
    assert.equal(variantLabel('микс 8–14 мм', UNSET), 'микс 8–14 мм')
  })
  it('длины нет — только изгиб', () => {
    assert.equal(variantLabel(UNSET, 'CC'), 'CC')
  })
  it('ничего нет — пустая строка: подпись не рисуют', () => {
    assert.equal(variantLabel(UNSET, UNSET), '')
  })
})

describe('lineName: строка заказа админки без пустых частей варианта', () => {
  it('«, изгиб —» снимается', () => {
    assert.equal(lineName('DUNE COCOA — микс 8–14 мм, изгиб —'), 'DUNE COCOA — микс 8–14 мм')
  })
  it('вариант «—, изгиб —» — остаётся одно название товара', () => {
    assert.equal(lineName('Клей для пучков — —, изгиб —'), 'Клей для пучков')
  })
  it('нет длины, есть изгиб — только изгиб', () => {
    assert.equal(lineName('BASIC — —, изгиб C'), 'BASIC — изгиб C')
  })
  it('полное название не меняется, тире внутри имени товара — тоже', () => {
    assert.equal(lineName('CLASSIC — 11 мм, изгиб C'), 'CLASSIC — 11 мм, изгиб C')
    assert.equal(lineName('CLASSIC 20D, C curl — MIDDLE'), 'CLASSIC 20D, C curl — MIDDLE')
    assert.equal(lineName('Пинцет изогнутый'), 'Пинцет изогнутый')
  })
})

describe('dropBlanks: метки первой вёрстки в текстах товара', () => {
  it('описание из одной метки — пустое', () => {
    assert.equal(dropBlanks('— ОПИСАНИЕ —'), '')
    assert.equal(dropBlanks('— DESCRIPTION —'), '')
    assert.equal(dropBlanks('— الوصف —'), '')
  })
  it('фраза с меткой снимается, остальной текст бренда — на месте', () => {
    assert.equal(
      dropBlanks('Клей для пучковых ресниц. Состав, объём и время схватывания: — УТОЧНЯЕТСЯ —'),
      'Клей для пучковых ресниц.',
    )
    assert.equal(
      dropBlanks('Tweezers, curved tips. Steel and size: — TO BE CONFIRMED —'),
      'Tweezers, curved tips.',
    )
    assert.equal(dropBlanks('ملقط بأطراف منحنية. الفولاذ والمقاس: — قيد التأكيد —'), 'ملقط بأطراف منحنية.')
  })
  it('обычный текст с тире не трогается', () => {
    const text = 'Объём 20D — плотный, угольно-чёрный. Длина 11 мм — основная.'
    assert.equal(dropBlanks(text), text)
    assert.equal(dropBlanks('Пучки — 20D — для нижнего ряда.'), 'Пучки — 20D — для нижнего ряда.')
  })
})

describe('productLd: разметка Product для поисковиков', () => {
  const opts = { brand: 'GLASS OWM', category: 'Ресницы' }

  it('описания нет — поля description нет, а не «— ОПИСАНИЕ —» или пустая строка', () => {
    const ld = productLd(product(), 'ru', opts)
    assert.equal('description' in ld, false)
  })
  it('описание есть — в разметке', () => {
    const ld = productLd(product({ description: { ru: 'Плоское основание.', en: '', ar: '' } }), 'ru', opts)
    assert.equal(ld.description, 'Плоское основание.')
  })
  it('цена 0 — без цены в оффере: поисковик прочитал бы «бесплатно»', () => {
    const ld = productLd(product({ price: 0 }), 'ru', opts)
    assert.equal('price' in ld.offers[0], false)
  })
  it('рубрики нет — поля category нет', () => {
    const ld = productLd(product(), 'ru', { ...opts, category: null })
    assert.equal('category' in ld, false)
  })
})
