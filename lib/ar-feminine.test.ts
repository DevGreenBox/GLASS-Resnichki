/**
 * Арабская витрина обращается к покупательнице в женском роде (пачка 9б):
 * «حاولي», «اختاري», «راسلينا», «طلبكِ», а не мужское «حاول», «اختر»,
 * «راسلنا», «طلبك». Раньше маркетинг и часть текстов были в женском роде, а
 * оформление и заказ — в мужском, и одна страница говорила с покупательницей
 * то так, то так. Сторож ищет в ar-строках всех словарей витрины известные
 * мужские формы как отдельные слова. Запуск: `pnpm test`.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { CONTENT } from './content.ts'
import { COLLAB_UI } from './collab.ts'
import { CHOSEN_UI } from './chosen.ts'
import { EVENTS_UI } from './events.ts'
import { MANAGER_ORDER_UI } from './manager-order.ts'

/** Все строки словаря с путём до них — чтобы в сообщении было видно, где форма. */
function strings(value: unknown, path: string, out: [string, string][] = []): [string, string][] {
  if (typeof value === 'string') out.push([path, value])
  else if (Array.isArray(value)) value.forEach((v, i) => strings(v, `${path}[${i}]`, out))
  else if (value && typeof value === 'object')
    for (const [k, v] of Object.entries(value)) strings(v, `${path}.${k}`, out)
  return out
}

/*
  Слово — буквы вместе с огласовками. `\b` в регулярных выражениях JS знает
  только латиницу: в арабской строке он не видит границы, и «اختر» нашлось бы
  внутри чего угодно. Поэтому строка режется на слова, и сравниваются слова
  целиком: «اختاري» — другое слово, чем «اختر», а не «اختر» с хвостом.
*/
const WORD = /[\p{L}\p{M}]+/gu

/*
  Огласовки снимаются все, кроме шадды: «حاولْ» и «حاول» — одно слово, а
  «حدّث» (обновите) и «حدث» (случилось — «ما الذي حدث» в письме о возврате),
  «غيّر» (измените) и «غير» (не-, другой) — разные. Татвиль — тоже долой.
*/
const MARKS = /[ً-ِْ-ٰٟـ]/g
const bare = (word: string) => word.replace(MARKS, '')

/**
 * Мужское повелительное наклонение (и «اختره», «احذفه» — с местоимением
 * предмета). Шадда — где без неё слово значит другое (см. `MARKS`).
 */
const MASCULINE = new Set([
  'حاول',
  'اختر',
  'اختره',
  'راسلنا',
  'راسل',
  'تحقّق',
  'تحقق',
  'أدخل',
  'اكتب',
  'تواصل',
  'انتظر',
  'اضغط',
  'أضف',
  'أزل',
  'غيّر',
  'ابحث',
  'افتح',
  'اذكر',
  'احذف',
  'احذفه',
  'احذفها',
  'قلّل',
  'قلل',
  'ارجع',
  'عد',
  'ادفع',
  'اطلب',
  'حدّث',
  'جرّب',
  'اتصل',
  'ابدأ',
  'اترك',
  'ضع',
  'ثبّت',
  'أرفق',
  'استفسر',
  'اعثر',
])

/** «لا تدفع» — мужской запрет; женский — «لا تدفعي». */
const NEGATED = new Set(['تدفع', 'تشدّ', 'تشد', 'تنس'])

/*
  Без касры — мужское прочтение: «أنت» (анта), «كنت قد دفعت», «طلبك», «معك».
  В строке без огласовок «ك» читается по соседним глаголам, но в коротких
  подписях («طلبك», «شكرًا لك») соседей нет, поэтому у местоимения
  покупательницы касра стоит всегда: «طلبكِ», «لكِ». Список — частые слова,
  а не все: «ك» в конце бывает и корнем («مشترك», «ذلك», «البنك»).
*/
const NEEDS_KASRA = new Set([
  'أنت',
  'كنت',
  'دفعت',
  'استخدمت',
  'لك',
  'معك',
  'طلبك',
  'يمكنك',
  'فيمكنك',
  'ويمكنك',
  'بطاقتك',
  'مصرفك',
  'ومصرفك',
  'رموشك',
])

/**
 * Слова, которые совпадают с мужской формой, но в этой строке ею не являются:
 * «وسيلة تواصل» — «способ связи», «تواصل» здесь масдар, а не «свяжись».
 */
const NOT_IMPERATIVE: Record<string, string[]> = {
  'collab.contact': ['تواصل'],
}

/** Мужские формы в строке — словами, как они в ней написаны. */
function masculineIn(text: string, allowed: readonly string[] = []): string[] {
  const raw = text.match(WORD) ?? []
  const words = raw.map(bare)
  const found: string[] = []
  words.forEach((word, i) => {
    if (allowed.includes(word)) return
    // «فتحقّق», «وقلّل», «فتواصل» — союз ف/و пишется слитно со словом. Только у
    // слов от трёх букв: иначе «وضع» (положение) читалось бы как «و» + «ضع».
    const stem = /^[فو]/.test(word) && word.length > 3 ? word.slice(1) : ''
    const masculine =
      MASCULINE.has(word) ||
      (stem.length >= 3 && MASCULINE.has(stem)) ||
      (NEGATED.has(word) && /^[فو]?لا$/.test(words[i - 1] ?? '')) ||
      NEEDS_KASRA.has(raw[i])
    if (masculine) found.push(raw[i])
  })
  return found
}

describe('ar: обращение к покупательнице — в женском роде', () => {
  it('сторож отличает мужские формы от женских и от похожих слов', () => {
    assert.deepEqual(masculineIn('حاول مرة أخرى'), ['حاول'])
    assert.deepEqual(masculineIn('حاولي مرة أخرى'), [])
    assert.deepEqual(masculineIn('اختر المدينة من القائمة'), ['اختر'])
    // «اختاري» содержит «اختار», а не «اختر»; «اختيار» — существительное.
    assert.deepEqual(masculineIn('اختاري المدينة، واختاريه من القائمة'), [])
    assert.deepEqual(masculineIn('اختيار حسب الطول'), [])
    assert.deepEqual(masculineIn('اختره من القائمة'), ['اختره'])
    assert.deepEqual(masculineIn('راسلنا'), ['راسلنا'])
    assert.deepEqual(masculineIn('راسلينا وسنساعدكِ'), [])
    assert.deepEqual(masculineIn('فتحقّق من الحالة'), ['فتحقّق'])
    assert.deepEqual(masculineIn('تحقق من العنوان'), ['تحقق'])
    assert.deepEqual(masculineIn('تحقّقي من العنوان'), [])
    assert.deepEqual(masculineIn('وإن لم يصل فتواصل مع المتجر'), ['فتواصل'])
    assert.deepEqual(masculineIn('تواصلي مع المتجر'), [])
    assert.deepEqual(masculineIn('التواصل'), [])
    assert.deepEqual(masculineIn('عد إلى هنا'), ['عد'])
    assert.deepEqual(masculineIn('عودي إلى هنا'), [])
    // С шаддой — «обновите», без — «случилось».
    assert.deepEqual(masculineIn('حدِّث الصفحة'), ['حدِّث'])
    assert.deepEqual(masculineIn('حدِّثي الصفحة'), [])
    assert.deepEqual(masculineIn('ما الذي حدث'), [])
    assert.deepEqual(masculineIn('غير متوفر'), [])
    assert.deepEqual(masculineIn('لا تدفع مرة أخرى'), ['تدفع'])
    assert.deepEqual(masculineIn('فلا تدفع'), ['تدفع'])
    assert.deepEqual(masculineIn('لا تدفعي مرة أخرى'), [])
    assert.deepEqual(masculineIn('أضف إلى السلة'), ['أضف'])
    assert.deepEqual(masculineIn('أضيفي إلى السلة'), [])
    // «وضع» — не «و» + «ضع»; «ضعي» — женская форма.
    assert.deepEqual(masculineIn('وضع'), [])
    assert.deepEqual(masculineIn('ضعي'), [])
    assert.deepEqual(masculineIn('بتأكيد الطلب أنت توافق'), ['أنت'])
    assert.deepEqual(masculineIn('بتأكيد الطلب أنتِ توافقين'), [])
    assert.deepEqual(masculineIn('طلبك محفوظ'), ['طلبك'])
    assert.deepEqual(masculineIn('طلبكِ محفوظ'), [])
    assert.deepEqual(masculineIn('إذا كنت قد دفعت'), ['كنت', 'دفعت'])
    assert.deepEqual(masculineIn('إذا كنتِ قد دفعتِ'), [])
    // Корень на «ك» — не местоимение.
    assert.deepEqual(masculineIn('هذا العنوان مشترك بالفعل. البنك'), [])
    assert.deepEqual(masculineIn('وسيلة تواصل أخرى', ['تواصل']), [])
  })

  const sources: [string, unknown][] = [
    ['content', CONTENT.ar],
    ['collab', COLLAB_UI.ar],
    ['chosen', CHOSEN_UI.ar],
    ['events', EVENTS_UI.ar],
    ['manager-order', MANAGER_ORDER_UI.ar],
  ]
  for (const [name, dict] of sources) {
    it(`${name}: ни одной мужской формы`, () => {
      const bad = strings(dict, name).flatMap(([path, text]) =>
        masculineIn(text, NOT_IMPERATIVE[path]).map((word) => `${path}: ${word}`),
      )
      assert.deepEqual(bad, [])
    })
  }
})
