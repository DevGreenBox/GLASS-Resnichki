/**
 * Почта покупателя (аудит A-20): витрина проверяет тем же правилом, что
 * схема заказа админки (`z.string().trim().email()` zod 4.4.3), и кириллицу
 * называет кириллицей.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { emailProblem, validEmail } from './checkout.ts'
import { refusalField } from './checkout-pay.ts'
import { CONTENT } from './content.ts'
import { LOCALES } from './i18n.ts'

/**
 * Ответы схемы почты админки на образцы — фикстура (пачка 9а+). Получена
 * 05.11.2026 прогоном `z.string().trim().email()` — то же, что
 * `customerContactSchema.email` в glass-admin-prod/lib/orders/schemas.ts, —
 * на zod 4.4.3 из glass-admin-prod/node_modules: `safeParse(образец).success`.
 * Своего zod у витрины нет (в node_modules/.pnpm он лишь транзитивный), а
 * сравнивать копию регулярного выражения с ней же ничего не проверяло.
 * Обновится zod в админке — прогнать образцы заново и сверить таблицу.
 */
const ADMIN_EMAIL: [string, boolean][] = [
  ["anna@example.com", true],
  [" anna.k+promo@mail.example.ru ", true],
  ["o'neil@example.co", true],
  ["a_b-c@sub.domain.org", true],
  ["x@y.io", true],
  ["ANNA@EXAMPLE.COM", true],
  ["1234@567.com", true],
  ["anna@xn--80a1acny.xn--p1ai", false],
  ["имя@почта.рф", false],
  ["anna@почта.рф", false],
  ["анна@example.com", false],
  ["anna@mail.ру", false],
  ["anna@exämple.com", false],
  ["anna..k@example.com", false],
  [".anna@example.com", false],
  ["anna.@example.com", false],
  ["anna@example", false],
  ["anna@example.c", false],
  ["anna@-example.com", false],
  ["anna@exa_mple.com", false],
  ["anna example@mail.ru", false],
  ["anna@@mail.ru", false],
  ["anna@mail..ru", false],
  ["anna@.mail.ru", false],
  ["anna@mail.r2", false],
  ["\"anna\"@example.com", false],
  ["anna@[127.0.0.1]", false],
  ["", false],
  [" ", false],
  ["anna", false],
  ["anna@example.com.", false],
  ["an*na@example.com", false],
  ["anna@example.co.uk", true],
  ["a@b.cd", true],
]

describe('validEmail: как у админки', () => {
  it('отвечает так же, как схема админки на zod 4.4.3, на всех образцах фикстуры', () => {
    for (const [v, accepted] of ADMIN_EMAIL) {
      assert.equal(validEmail(v), accepted, JSON.stringify(v))
    }
  })
  it('в фикстуре есть и принятые, и отвергнутые — включая кириллицу и punycode', () => {
    assert.ok(ADMIN_EMAIL.some(([, ok]) => ok) && ADMIN_EMAIL.some(([, ok]) => !ok))
    assert.ok(ADMIN_EMAIL.some(([v, ok]) => v === 'имя@почта.рф' && !ok))
    assert.ok(ADMIN_EMAIL.some(([v, ok]) => v.includes('xn--') && !ok))
  })
  it('кириллицу больше не пропускает (раньше «имя@почта.рф» проходил, а админка отвечала 400)', () => {
    assert.equal(validEmail('имя@почта.рф'), false)
    assert.equal(validEmail('anna@example.com'), true)
  })
  it('длиннее 254 знаков — нет', () => {
    assert.equal(validEmail(`${'a'.repeat(250)}@example.com`), false)
  })
})

describe('emailProblem: что сказать под полем', () => {
  it('по виду адрес, но не латиницей — latin', () => {
    for (const v of ['имя@почта.рф', 'anna@почта.рф', 'анна@example.com', 'anna@mail.ру']) {
      assert.equal(emailProblem(v), 'latin', v)
    }
  })
  it('прочее — format, верный — null', () => {
    for (const v of ['anna', 'anna@example', 'anna..k@example.com', '', 'имя']) {
      assert.equal(emailProblem(v), 'format', v)
    }
    assert.equal(emailProblem(' anna@example.com '), null)
  })
  for (const lang of LOCALES) {
    it(`${lang}: текст про латиницу есть и не тот же, что про собаку и точку`, () => {
      const c = CONTENT[lang].checkout
      assert.ok(c.badEmailLatin)
      assert.notEqual(c.badEmailLatin, c.badEmail)
    })
  }
})

describe('refusalField: отказ схемы админки по почте — на поле почты', () => {
  it('400 с текстом zod про почту — email', () => {
    assert.equal(refusalField(400, { message: 'Invalid email address' }), 'email')
    assert.equal(refusalField(400, { message: 'Некорректный адрес почты' }), 'email')
  })
  it('другой текст или не 400 — нет поля', () => {
    assert.equal(refusalField(400, { message: 'Too small: expected string to have >=1 characters' }), null)
    assert.equal(refusalField(422, { message: 'Invalid email address' }), null)
    assert.equal(refusalField(400, undefined), null)
  })
})
