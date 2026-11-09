/**
 * Образы и коллекции по живому каталогу (E-03): на витрине только то, под
 * что в каталоге админки есть товары, — без пустых рядов и переходов в
 * «Ничего не нашлось». Запуск: `pnpm test`.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { LOOKS, lookCount, lookLengths, lookQuery, visibleLooks } from './looks.ts'
import { COLLECTION_SLUGS, pickBySlugs, type Product } from './catalog.ts'

const product = (
  slug: string,
  lengths: string[],
  { category = 'lashes', rank = 0, images = [] as string[] }: Partial<Pick<Product, 'rank' | 'images'>> & {
    category?: Product['category']
  } = {},
): Product => ({
  id: slug,
  slug,
  name: { ru: slug, en: slug, ar: slug },
  summary: { ru: '', en: '', ar: '' },
  description: { ru: '', en: '', ar: '' },
  category,
  price: 1290,
  images,
  rank,
  variants: lengths.map((length, i) => ({ sku: `${slug}-${i}`, length, curl: '—', inStock: true })),
})

/* Ассортимент админки на 04.11.2026: длины только «микс 8–14 мм» и «микс 10–14 мм». */
const NOW = [
  product('arrow-look', ['микс 8–14 мм'], { rank: 2, images: ['https://admin.glassowm.com/media/arrow.jpg'] }),
  product('silk-swirl', ['микс 8–14 мм'], { rank: 1 }),
  product('opulent-outline', ['микс 10–14 мм'], { rank: 3 }),
  product('lash-glue', ['5 мл'], { category: 'care' }),
]

/** Тот же отбор, что у сетки каталога по ссылке образа (CatalogView: категория + длина варианта). */
function catalogFinds(products: Product[], query: URLSearchParams): number {
  const lengths = (query.get('length') ?? '').split(',').filter(Boolean)
  return products.filter(
    (p) =>
      p.category === query.get('category') && p.variants.some((v) => lengths.includes(v.length)),
  ).length
}

describe('visibleLooks: образы, под которые в каталоге есть товары', () => {
  it('нынешний каталог — только образы с микс 8–14 и микс 10–14, остальные скрыты', () => {
    const shown = visibleLooks(NOW)
    assert.deepEqual(
      shown.map((s) => s.index),
      [1, 3],
    )
    assert.deepEqual(
      shown.map((s) => s.count),
      [2, 1],
    )
  })

  it('каждая показанная ссылка находит в каталоге ровно столько, сколько обещано', () => {
    for (const s of visibleLooks(NOW)) {
      const found = catalogFinds(NOW, lookQuery(NOW, s.look))
      assert.ok(found > 0, `образ ${s.index}`)
      assert.equal(found, s.count, `образ ${s.index}`)
    }
  })

  it('кадр — первого по порядку товара образа с фотографией, без неё — свой кадр образа', () => {
    const [wispy, volume] = visibleLooks(NOW)
    assert.equal(wispy.image, 'https://admin.glassowm.com/media/arrow.jpg')
    assert.equal(volume.image, LOOKS[3].image)
  })

  it('каталог пуст или в нём нет ресниц — образов нет вовсе', () => {
    assert.deepEqual(visibleLooks([]), [])
    assert.deepEqual(visibleLooks([NOW[3]]), [])
  })

  it('уход с подходящей длиной в образ не попадает: образы — про ресницы', () => {
    const odd = product('odd-care', ['микс 8–14 мм'], { category: 'care' })
    assert.equal(lookCount([odd], LOOKS[1]), 0)
    assert.deepEqual(visibleLooks([odd]), [])
  })

  it('прежний ассортимент (8, 11, 14 мм, лента) по-прежнему находит свои образы', () => {
    const old = [
      product('basic-curl-c-baby-8', ['8 мм']),
      product('classic-curl-c-inspiration-14', ['14 мм']),
      product('reusable-mega-voluminous-flamboyance', ['лента']),
    ]
    assert.deepEqual(
      visibleLooks(old).map((s) => s.index),
      [0, 2, 3],
    )
  })
})

describe('lookQuery: в адресе и плашках только длины, которые есть в продаже (З-4)', () => {
  const lengthsOf = (q: URLSearchParams) => (q.get('length') ?? '').split(',').filter(Boolean)

  it('WISPY на нынешнем каталоге — одна «микс 8–14 мм», без 8–13, 11–14, 8–16 и 10–18', () => {
    assert.deepEqual(lengthsOf(lookQuery(NOW, LOOKS[1])), ['микс 8–14 мм'])
    assert.deepEqual(lookLengths(NOW, LOOKS[1]), ['микс 8–14 мм'])
  })

  it('VOLUME — только «микс 10–14 мм», ленты в продаже нет', () => {
    assert.deepEqual(lengthsOf(lookQuery(NOW, LOOKS[3])), ['микс 10–14 мм'])
  })

  it('вернулась длина из образа — вернулась и в адрес, порядок — образа', () => {
    const back = [...NOW, product('mix-8-13', ['микс 8–13 мм'])]
    assert.deepEqual(lengthsOf(lookQuery(back, LOOKS[1])), ['микс 8–14 мм', 'микс 8–13 мм'])
  })

  it('длина у ухода в адрес ресничного образа не попадает: сетка её бы не нашла', () => {
    const odd = product('odd-care', ['микс 8–13 мм'], { category: 'care' })
    assert.deepEqual(lookLengths([...NOW, odd], LOOKS[1]), ['микс 8–14 мм'])
  })

  it('категория остаётся в адресе', () => {
    assert.equal(lookQuery(NOW, LOOKS[1]).get('category'), 'lashes')
  })
})

describe('pickBySlugs: коллекции из тех, что есть в каталоге', () => {
  it('ни одной коллекционной линейки в каталоге — пусто, ряд и колонку меню не рисуют', () => {
    assert.deepEqual(pickBySlugs(NOW, COLLECTION_SLUGS), [])
  })

  it('порядок — витрины, а не каталога; отсутствующие пропускаются', () => {
    const list = [product('sun-glare', []), product('modern-bride', [])]
    assert.deepEqual(
      pickBySlugs(list, COLLECTION_SLUGS).map((p) => p.slug),
      ['modern-bride', 'sun-glare'],
    )
  })
})
