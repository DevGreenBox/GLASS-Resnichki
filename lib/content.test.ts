/**
 * Тексты витрины без заглушек и пометок для заказчика (E-01, E-02): покупатель
 * не видит ни `— ДАННЫЕ —`, ни «съёмку ждём от клиента» ни на одном языке.
 * Где данных нет — блок скрыт, а не размечен рамкой. Запуск: `pnpm test`.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { BLANKS, CONTENT } from './content.ts'
import { LOCALES } from './i18n.ts'

/** Все строки словаря с путём до них — чтобы в сообщении было видно, где дыра. */
function strings(value: unknown, path: string, out: [string, string][] = []): [string, string][] {
  if (typeof value === 'string') out.push([path, value])
  else if (Array.isArray(value)) value.forEach((v, i) => strings(v, `${path}[${i}]`, out))
  else if (value && typeof value === 'object')
    for (const [k, v] of Object.entries(value)) strings(v, `${path}.${k}`, out)
  return out
}

/** Метки и пометки, которые раньше стояли на боевых страницах. */
const FORBIDDEN = [
  /— ДАННЫЕ —/,
  /— СРОК —/,
  /— ОТЗЫВ —/,
  /— ФОТО —/,
  /— PHOTO —/,
  /— صورة —/,
  /— ЦЕНА —/,
  /— PRICE —/,
  /— السعر —/,
  /ждём от клиента/i,
  /ждёт данных/i,
  /сюда встанут/i,
  /awaiting the brand/i,
  /waiting on the brand/i,
  /real reviews go in/i,
  /بانتظار تصوير العلامة/,
  /بانتظار العلامة/,
]

describe('CONTENT: заглушек и пометок для заказчика нет', () => {
  for (const lang of LOCALES) {
    it(`${lang}: ни одной строки с меткой или пометкой`, () => {
      const bad = strings(CONTENT[lang], lang).filter(([, s]) => FORBIDDEN.some((re) => re.test(s)))
      assert.deepEqual(bad, [])
    })
  }

  it('меток «данные», «срок», «отзыв» больше нет и в BLANKS — подставить их некуда', () => {
    assert.deepEqual(Object.keys(BLANKS).filter((k) => ['data', 'term', 'review'].includes(k)), [])
  })

  it('стоимость курьера — по городу, как её и считает оформление, а не «по адресу»', () => {
    const courier = (lang: (typeof LOCALES)[number]) => CONTENT[lang].info.delivery.methods[0].cost
    assert.match(courier('ru'), /по городу/)
    assert.match(courier('en'), /city/)
    assert.match(courier('ar'), /المدينة/)
    for (const lang of LOCALES) assert.doesNotMatch(courier(lang), /адрес|address|العنوان/, lang)
  })

  it('срок СДЭК в таблице доставки — словами, без выдуманных чисел', () => {
    for (const lang of LOCALES) {
      for (const m of CONTENT[lang].info.delivery.methods) {
        assert.doesNotMatch(m.time, /\d/, `${lang}: ${m.name}`)
        assert.notEqual(m.time.trim(), '', `${lang}: ${m.name}`)
      }
    }
  })

  it('отзыв (блок рисуется, только когда они есть) — с текстом и именем', () => {
    for (const lang of LOCALES) {
      for (const r of CONTENT[lang].blocks.reviews) {
        assert.ok(r.text.trim() && r.name.trim(), lang)
      }
    }
  })
})
