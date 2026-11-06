/**
 * Валюта витрины и сумма к списанию (аудит A-16, B-03, E-18): магазин
 * принимает оплату только в рублях, а цены в другой валюте — справочные.
 * Запуск: `pnpm test`.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  COUNTRIES,
  CURRENCIES,
  LANG_COOKIE,
  OTHER_COUNTRY,
  SHOP_CURRENCY,
  chargeAmounts,
  fallbackLocale,
  formatAmount,
  formatLength,
  formatPrice,
  langCookie,
  langHref,
  langPath,
  countryLabel,
  countryTo,
  pickCountry,
  pageHref,
  preferredLocale,
  shownPrice,
  approxKey,
  convertRub,
  parseShopRates,
  rateKind,
  rateMult,
  RATES,
} from './i18n.ts'
import { foreignCharge } from './pay-options.ts'

describe('shownPrice: цена прайса в валюте витрины', () => {
  it('в рублях — как есть, без «≈»: это и есть сумма списания', () => {
    assert.equal(shownPrice(1290, 'RUB', 'ru'), formatPrice(1290, 'RUB', 'ru'))
    assert.doesNotMatch(shownPrice(1290, 'RUB', 'ar'), /≈/)
  })
  it('в другой валюте — со знаком «≈»: пересчёт по курсу витрины, а не цена к оплате', () => {
    for (const currency of CURRENCIES.filter((c) => c !== 'RUB')) {
      const shown = shownPrice(1290, currency, 'ru')
      assert.match(shown, /^≈ /, currency)
      assert.ok(shown.endsWith(formatPrice(1290, currency, 'ru')), currency)
    }
  })
})

describe('chargeAmounts: сумма к списанию и справочный пересчёт', () => {
  it('витрина в AED: к оплате — рубли из расчёта, рядом ≈ AED', () => {
    const { charge, approx } = chargeAmounts(1425, 'RUB', 'AED', 'ru')
    assert.equal(charge, formatAmount(1425, 'RUB', 'ru'))
    assert.match(charge, /^1\s425\s₽$/)
    assert.equal(approx, shownPrice(1425, 'AED', 'ru'))
    assert.match(approx ?? '', /^≈ 57,00 AED$/)
  })
  it('витрина в рублях — пересчитывать нечего, справочной суммы нет', () => {
    assert.deepEqual(chargeAmounts(1425, 'RUB', 'RUB', 'en'), { charge: formatAmount(1425, 'RUB', 'en'), approx: null })
  })
  it('B-03: сумма заказа не зависит от валюты в шапке — без пересчёта, как пришла из админки', () => {
    const charges = new Set(CURRENCIES.map((shown) => chargeAmounts(1640, SHOP_CURRENCY, shown, 'ar').charge))
    assert.equal(charges.size, 1)
    assert.deepEqual([...charges], [formatAmount(1640, 'RUB', 'ar')])
  })
  it('магазин считает не в рублях — сумма в его валюте, справочной нет: курса от неё у витрины нет', () => {
    assert.deepEqual(chargeAmounts(7857, 'KZT', 'AED', 'ru'), { charge: formatAmount(7857, 'KZT', 'ru'), approx: null })
  })
})

describe('formatPrice: незнакомая валюта не даёт NaN (E-13)', () => {
  it('валюта не из списка — цена в рублях, а не «NaN» и не исключение', () => {
    const odd = 'GBP' as (typeof CURRENCIES)[number]
    assert.equal(formatPrice(1290, odd, 'ru'), formatPrice(1290, 'RUB', 'ru'))
    assert.doesNotThrow(() => formatPrice(1290, '' as (typeof CURRENCIES)[number], 'en'))
  })
})

describe('langHref: переключатель языка сохраняет адрес (E-12)', () => {
  it('меняет только язык; путь, фильтры, поиск и якорь — те же', () => {
    assert.equal(
      langHref('en', '/ru/catalog', '?cat=lashes&len=8-14&stock=1&sort=price-up', ''),
      '/en/catalog?cat=lashes&len=8-14&stock=1&sort=price-up',
    )
    assert.equal(langHref('ar', '/ru/catalog', '?q=клей', '#grid'), `/ar/catalog?q=${encodeURIComponent('клей')}#grid`)
    assert.equal(langHref('en', '/ru', '', ''), '/en')
    assert.equal(langHref('ru', '/en/', '', '#looks'), '/ru#looks')
  })

  it('ключ заказа (`token`) в новый адрес не переносится, остальное — да', () => {
    assert.equal(
      langHref('en', '/ru/orders/GLS-2026-000101', '?token=secret&payment=failed', ''),
      '/en/orders/GLS-2026-000101?payment=failed',
    )
    assert.equal(langHref('en', '/ru/orders/GLS-1', '?token=secret', ''), '/en/orders/GLS-1')
  })

  it('пустой якорь «#» не дописывается', () => {
    assert.equal(langHref('en', '/ru/cart', '?', '#'), '/en/cart')
  })
})

describe('formatLength: длина варианта на языке витрины (E-10)', () => {
  it('en/ar: «микс 8–14 мм» переводится словами и единицей, цифры и тире — как есть', () => {
    assert.equal(formatLength('микс 8–14 мм', 'en'), 'mix 8–14 mm')
    assert.equal(formatLength('микс 8–14 мм', 'ar'), 'ميكس 8–14 مم')
    assert.equal(formatLength('14 мм', 'en'), '14 mm')
    assert.equal(formatLength('лента', 'en'), 'strip')
  })

  it('ru — без изменений', () => {
    assert.equal(formatLength('микс 8–14 мм', 'ru'), 'микс 8–14 мм')
    assert.equal(formatLength('лента', 'ru'), 'лента')
  })

  it('из админки как набрали: заглавная, слитно с числом, слово внутри строки, мл', () => {
    assert.equal(formatLength('Микс 10–14 мм', 'en'), 'Mix 10–14 mm')
    assert.equal(formatLength('микс 8-14мм', 'en'), 'mix 8-14mm')
    assert.equal(formatLength('20D · лента и микс', 'en'), '20D · strip и mix')
    assert.equal(formatLength('5 мл', 'en'), '5 ml')
    assert.equal(formatLength('5 мл', 'ar'), '5 مل')
  })

  it('неизвестные слова остаются как есть, части слов не переводятся', () => {
    assert.equal(formatLength('миксы 8 мм', 'en'), 'миксы 8 mm')
    assert.equal(formatLength('ленточные', 'en'), 'ленточные')
    assert.equal(formatLength('—', 'en'), '—')
  })
})

describe('preferredLocale: выбранный язык сильнее языка браузера (E-12)', () => {
  it('сохранённый выбор — он; нет или не наш — по заголовку браузера', () => {
    assert.equal(preferredLocale('en', 'ru-RU,ru;q=0.9'), 'en')
    assert.equal(preferredLocale('ar', null), 'ar')
    assert.equal(preferredLocale(undefined, 'ru-RU,ru;q=0.9'), 'ru')
    assert.equal(preferredLocale('de', 'ru-RU'), 'ru')
    assert.equal(preferredLocale('', 'en-US'), 'en')
  })

  it('cookie выбора: имя, год жизни, весь сайт; Secure — только по https', () => {
    assert.equal(LANG_COOKIE, 'glass_lang')
    const plain = langCookie('en', false)
    assert.match(plain, /^glass_lang=en; /)
    assert.match(plain, /Max-Age=31536000/)
    assert.match(plain, /Path=\//)
    assert.match(plain, /SameSite=Lax/)
    assert.doesNotMatch(plain, /Secure/)
    assert.match(langCookie('ar', true), /; Secure$/)
  })
})

describe('langPath: адрес без языка ведёт на язык посетителя (пачка 8б)', () => {
  it('путь под языком, параметры — целиком', () => {
    assert.equal(langPath('ru', '/catalog', {}), '/ru/catalog')
    assert.equal(
      langPath('en', '/catalog', { category: 'lashes', length: 'микс 8–14 мм' }),
      `/en/catalog?category=lashes&length=${encodeURIComponent('микс 8–14 мм').replace(/%20/g, '+')}`,
    )
    assert.equal(langPath('ar', '/info/delivery', {}), '/ar/info/delivery')
  })

  it('ссылка из письма: ключ заказа переносится, повтор параметра — первым значением', () => {
    assert.equal(
      langPath('ru', '/orders/GLS-2026-000101', { token: 'abc', payment: 'failed' }),
      '/ru/orders/GLS-2026-000101?token=abc&payment=failed',
    )
    assert.equal(langPath('en', '/cart', { a: ['1', '2'], b: undefined, c: [] }), '/en/cart?a=1')
  })
})

describe('pageHref: ссылка из записи блога — на языке страницы (пачка 8б)', () => {
  const own = ['glassowm.com', '127.0.0.1:4721']

  it('свой абсолютный адрес — путём на языке страницы', () => {
    assert.equal(pageHref('https://glassowm.com/ru/product/invisible-needle', 'en', own), '/en/product/invisible-needle')
    assert.equal(pageHref('https://www.glassowm.com/ru/product/x?a=1#b', 'ar', own), '/ar/product/x?a=1#b')
    assert.equal(pageHref('http://127.0.0.1:4721/ru/catalog', 'en', own), '/en/catalog')
  })

  it('свой путь с языком — язык страницы; без языка — дописывается', () => {
    assert.equal(pageHref('/ru/product/silk-swirl', 'ar', own), '/ar/product/silk-swirl')
    assert.equal(pageHref('/product/silk-swirl', 'en', own), '/en/product/silk-swirl')
    assert.equal(pageHref('/en', 'ru', own), '/ru')
    assert.equal(pageHref('/', 'ar', own), '/ar')
  })

  it('чужой адрес — как есть', () => {
    assert.equal(pageHref('https://www.instagram.com/glass.eyelashes/', 'en', own), 'https://www.instagram.com/glass.eyelashes/')
    assert.equal(pageHref('https://glassowm.com.evil.example/ru/x', 'en', own), 'https://glassowm.com.evil.example/ru/x')
  })
})

describe('fallbackLocale: текст без перевода — на языке оригинала (пачка 8б)', () => {
  it('перевод есть — язык страницы', () => {
    assert.equal(fallbackLocale('ar', (l) => l === 'ar' || l === 'ru'), 'ar')
  })
  it('перевода нет — русский, базовый язык админки; нет и его — первый, где текст есть', () => {
    assert.equal(fallbackLocale('ar', (l) => l === 'ru' || l === 'en'), 'ru')
    assert.equal(fallbackLocale('ar', (l) => l === 'en'), 'en')
  })
  it('текста нет ни на одном — язык страницы', () => {
    assert.equal(fallbackLocale('en', () => false), 'en')
  })
})

describe('«Другая страна» в выборе страны (пачка 10г, Т3)', () => {
  const other = COUNTRIES.find((c) => c.code === OTHER_COUNTRY)

  it('есть, последней, с названием на трёх языках и валютой прайса для зарубежья', () => {
    assert.ok(other)
    assert.equal(COUNTRIES.at(-1)?.code, OTHER_COUNTRY)
    assert.equal(other.currency, 'USD')
    assert.ok((CURRENCIES as readonly string[]).includes(other.currency))
    assert.equal(other.name.ru, 'Другая страна')
    assert.equal(other.name.en, 'Other country')
    assert.equal(other.name.ar, 'بلد آخر')
    assert.equal(countryLabel(other, 'ru'), 'Другая страна · USD')
  })

  it('после предлога — «в другую страну», «to another country»: «Доставку в {country} оформляем через менеджера»', () => {
    assert.ok(other)
    assert.equal(countryTo(other, 'ru'), 'другую страну')
    assert.equal(countryTo(other, 'en'), 'another country')
    assert.equal(countryTo(other, 'ar'), 'بلد آخر')
  })

  it('коды стран — разные; «Другая страна» не выдаёт себя за код ISO', () => {
    const codes = COUNTRIES.map((c) => c.code)
    assert.equal(new Set(codes).size, codes.length)
    assert.doesNotMatch(OTHER_COUNTRY, /^[A-Z]{2}$/)
  })

  it('догадка по заголовку браузера её не выбирает: страну без списка покупательница выбирает сама', () => {
    for (const lang of ['ru', 'en', 'ar'] as const) {
      assert.notEqual(pickCountry('ka-GE,ka;q=0.9', lang), OTHER_COUNTRY)
      assert.notEqual(pickCountry('he-IL', lang), OTHER_COUNTRY)
      assert.notEqual(pickCountry('de-OTHER', lang), OTHER_COUNTRY)
    }
  })
})

describe('Курсы витрины из админки (сквозная проверка сдачи, С-1): цена на карточке сходится с суммой к оплате', () => {
  const rates = parseShopRates({
    USD: { value: '82.1400', date: '2026-11-07', source: 'cbr' },
    EUR: { value: '95.00', date: '2026-11-07', source: 'manual' },
    AED: { value: '22.3650', date: '2026-11-07', source: 'cbr' },
    XXX: { value: '1', date: '2026-11-07', source: 'cbr' },
    KZT: { value: 'мусор', date: '2026-11-07', source: 'cbr' },
    BYN: { value: '27.5', date: 'вчера', source: 'cbr' },
  })
  it('разбор: только валюты витрины с курсом и датой по форме; источник — cbr или manual', () => {
    assert.deepEqual(Object.keys(rates).sort(), ['AED', 'EUR', 'USD'])
    assert.deepEqual(rates.USD, { value: 82.14, date: '2026-11-07', source: 'cbr' })
    assert.equal(rates.EUR?.source, 'manual')
    assert.deepEqual(parseShopRates(null), {})
    assert.deepEqual(parseShopRates([1, 2]), {})
  })
  it('пересчёт по курсу админки — тем же правилом, что сумма к оплате (вверх до цента)', () => {
    assert.equal(convertRub(890, 'USD', rates), foreignCharge(890, 82.14))
    assert.equal(convertRub(890, 'USD', rates), 10.84)
    assert.equal(convertRub(1640, 'EUR', rates), foreignCharge(1640, 95))
    assert.equal(formatPrice(890, 'USD', 'en', rates), '$10.84')
    const shown = shownPrice(890, 'USD', 'en', rates)
    assert.ok(shown.startsWith('≈') && shown.endsWith('$10.84'), shown)
  })
  it('курса в админке нет — запасной зашитый; подпись — «ориентировочно», а не «по курсу магазина»', () => {
    assert.equal(convertRub(1000, 'KZT', rates), 1000 * RATES.KZT)
    assert.equal(rateKind('KZT', rates), 'rough')
    assert.equal(rateKind('USD', rates), 'cbr')
    assert.equal(rateKind('EUR', rates), 'manual')
    assert.equal(rateKind('RUB', rates), null)
    assert.equal(approxKey('rough'), 'approxRough')
    assert.equal(approxKey('cbr'), 'approxCbr')
    assert.equal(approxKey('manual'), 'approx')
    // Без курсов вовсе — как раньше, по зашитым.
    assert.equal(formatPrice(1290, 'AED', 'ru'), formatPrice(1290, 'AED', 'ru', {}))
  })
  it('множитель для фильтра цены — тот же курс', () => {
    assert.equal(rateMult('USD', rates), 1 / 82.14)
    assert.equal(rateMult('KZT', rates), RATES.KZT)
    assert.equal(rateMult('RUB', rates), 1)
  })
  it('справочная сумма у итога — по курсу админки', () => {
    assert.equal(chargeAmounts(1640, 'RUB', 'USD', 'ru', rates).approx, shownPrice(1640, 'USD', 'ru', rates))
  })
})
