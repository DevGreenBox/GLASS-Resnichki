/**
 * Тексты витрины без заглушек и пометок для заказчика (E-01, E-02): покупатель
 * не видит ни `— ДАННЫЕ —`, ни «съёмку ждём от клиента» ни на одном языке.
 * Где данных нет — блок скрыт, а не размечен рамкой. Запуск: `pnpm test`.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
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

describe('тексты без пустых обещаний (пачка 10г, Н3, Н7, Н9, Н11)', () => {
  const again = { ru: /не платите повторно/, en: /do not pay again/, ar: /لا تدفعي مرة أخرى/ }
  for (const lang of LOCALES) {
    it(`${lang}: подписка — «адрес подписан», а не «проверьте почту»: писем подтверждения нет (Н3)`, () => {
      assert.doesNotMatch(CONTENT[lang].footer.subscribeOk, /почт|inbox|بريد/i)
    })
    it(`${lang}: долго ждём банк — у «Оплатить» сказано «не платите повторно» (Н9)`, () => {
      const p = CONTENT[lang].checkout.pay
      for (const text of [p.pendingLong, p.returned, p.stale]) assert.match(text, again[lang])
    })
    it(`${lang}: возврат — «тем же способом», а не «на карту»: платят и по СБП (Н11)`, () => {
      const p = CONTENT[lang].checkout.pay
      for (const text of [p.cancelledRefund, p.returnRefund, p.lateRefund]) {
        assert.doesNotMatch(text, /на карту|to your card|إلى بطاقتكِ/)
      }
    })
    it(`${lang}: города нет у СДЭК — подсказка, что делать: ближайший город (Н7)`, () => {
      assert.match(CONTENT[lang].checkout.cityEmpty, /ближайш|nearest|أقرب/)
    })
  }
})

describe('«через менеджера» не обещает оплату, которой нет (пачка 10г, Т8, Т2)', () => {
  /** Все строки словаря одной кучей — обещание могло остаться где угодно. */
  const all = (v: unknown): string[] =>
    typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(all) : v && typeof v === 'object' ? Object.values(v).flatMap(all) : []
  for (const lang of LOCALES) {
    it(`${lang}: нет «расскажет, как оплатить» — менеджер «предложит способ оплаты и доставки»`, () => {
      for (const text of all(CONTENT[lang])) {
        assert.doesNotMatch(text, /расскажет, как оплатить|explain how to pay|يشرح (لكِ )?طريقة (دفع|الدفع)/, text)
      }
      const info = CONTENT[lang].info.delivery.body.join(' ')
      assert.match(info, /предложит способ оплаты и доставки|suggest how to pay and ship|يقترح عليكِ طريقة الدفع والتوصيل/)
    })
    it(`${lang}: «Доставка и оплата» не говорит «только картой российского банка» — есть и иностранная карта`, () => {
      const info = CONTENT[lang].info.delivery.body.join(' ')
      assert.match(info, /иностранн|foreign|أجنبي/)
      // Долларов в кабинете Продамуса нет (09.11.2026): обещать их нельзя, подпись евро обязательна.
      assert.doesNotMatch(info, /доллар|dollar|دولار/i)
      assert.match(info, /кроме России, США и Украины|except Russia, the USA and Ukraine|عدا روسيا والولايات المتحدة وأوكرانيا/)
    })
  }
})

describe('Телефон на оформлении: подпись называет правило 10–15 цифр, а не «короче десяти» (ревью сдачи, М-2)', () => {
  for (const lang of LOCALES) {
    it(`${lang}: длинный номер не получает «короче десяти цифр»`, () => {
      assert.match(CONTENT[lang].checkout.badPhone, /10.*15/)
    })
  }
})

describe('Справочная сумма подписана честно (сквозная проверка сдачи, С-1)', () => {
  for (const lang of LOCALES) {
    it(`${lang}: по курсу ЦБ, по курсу магазина, ориентировочно — три подписи с {sum}`, () => {
      const c = CONTENT[lang].checkout
      for (const text of [c.approx, c.approxCbr, c.approxRough]) assert.match(text, /\{sum\}/)
      assert.doesNotMatch(c.approxRough, /курсу магазина|shop’s rate|سعر المتجر/)
      assert.match(c.approxRough, /ориентировочно|approximate|تقريب/)
    })
    it(`${lang}: цена на карточке — чей курс и сумма в рублях (Н-3)`, () => {
      const p = CONTENT[lang].product
      assert.ok(p.rateNote.cbr && p.rateNote.manual && p.rateNote.rough)
      assert.match(p.rubPrice, /\{sum\}/)
      assert.match(p.rubList, /\{sum\}/)
      // У страны через менеджера не обещаем, в чём она будет платить.
      assert.doesNotMatch(p.rubList, /Оплата|Charged|الدفع/)
    })
    it(`${lang}: доставка по договорённости и пункт выдачи без адреса — словами`, () => {
      const s = CONTENT[lang].checkout.status
      assert.ok(s.methods.arranged && s.arrangedNote && s.pointCode.includes('{code}'))
      // Номер менеджера уже на экране — «номер он сообщит сам» было бы неправдой (мелочь 7).
      assert.doesNotMatch(s.arrangedTrackNote, /сообщит сам|will tell you himself|سيخبركِ/)
    })
  }
})

describe('У кнопки «Оплатить» есть путь к живому человеку (поиск тупиков 09.11)', () => {
  for (const lang of LOCALES) {
    it(`${lang}: подпись про менеджера`, () => {
      assert.match(CONTENT[lang].checkout.pay.help, /менеджеру|manager|المدير/)
    })
  }
})

describe('Страница заказа: сбой чтения не говорит об отправке заказа (поиск тупиков 09.11)', () => {
  for (const lang of LOCALES) {
    it(`${lang}: «не загрузился», без «второго заказа» и «не подключено»`, () => {
      const s = CONTENT[lang].checkout.status
      assert.ok(s.errLoad)
      assert.doesNotMatch(s.errLoad, /второй заказ|second order|طلباً ثانياً|не подключено/)
    })
    it(`${lang}: посылка вернулась, отправка отменена — словами`, () => {
      const s = CONTENT[lang].checkout.status
      assert.ok(s.deliveryReturned && s.deliveryCancelled)
    })
  }
})

describe('Тексты для покупательницы — без служебных слов (показ заказчице, 09.11)', () => {
  for (const lang of LOCALES) {
    it(`${lang}: ни «ключа», ни «вернул», ни «прайса витрины»`, () => {
      const c = CONTENT[lang]
      for (const text of [c.checkout.done.note, c.checkout.done.noKey, c.checkout.status.noToken]) {
        assert.doesNotMatch(text, /ключ|\bkey\b|مفتاح/i)
      }
      assert.doesNotMatch(c.checkout.lead, /вернул|returned|أعاده/)
      assert.doesNotMatch(c.cart.pricePending, /[Пп]райс|Storefront|الواجهة/)
    })
    it(`${lang}: другой браузер — путь по ссылке из письма и контакты остаются`, () => {
      const c = CONTENT[lang].checkout
      for (const text of [c.done.noKey, c.status.noToken]) assert.match(text, /письма|email|البريد/)
    })
  }
})

describe('Порог бесплатной доставки: сумма со скидкой, как считает админка (поиск тупиков, Н16)', () => {
  for (const lang of LOCALES) {
    it(`${lang}: текст говорит про скидку и называет сумму`, () => {
      const free = CONTENT[lang].info.delivery.free
      assert.match(free, /\{sum\}/)
      assert.match(free, /скидк|discount|الخصم/)
    })
  }
})

describe('Оферты на витрине нет — и мёртвых ссылок на неё (аудит E-01, Н-9)', () => {
  const root = join(import.meta.dirname, '..')
  /** Исходники витрины, без тестов. */
  const sources = (dir: string): string[] =>
    readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => {
      const rel = join(dir, e.name)
      if (e.isDirectory()) return sources(rel)
      return /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [rel] : []
    })
  const infoPage = readFileSync(join(root, 'app/[lang]/info/[slug]/page.tsx'), 'utf8')
  const hasOffer = /INFO_SLUGS = \[[^\]]*'offer'/.test(infoPage)

  it('страницы оферты нет — ни одна ссылка на неё не ведёт: придёт текст, вернутся вместе', () => {
    if (hasOffer) return
    const bad = ['app', 'components', 'lib'].flatMap(sources).filter((f) => {
      return /info\/offer/.test(readFileSync(join(root, f), 'utf8'))
    })
    assert.deepEqual(bad, [])
  })
  for (const lang of LOCALES) {
    it(`${lang}: строка реквизитов подписана продавцом, а не офертой`, () => {
      assert.ok(CONTENT[lang].info.contacts.seller)
      assert.doesNotMatch(CONTENT[lang].info.contacts.seller, /Оферта|Terms|الشروط/)
      if (!hasOffer) assert.equal('offer' in CONTENT[lang].footer, false)
    })
  }
})
