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

/** `regexes.email` из zod/v4/core/regexes.js 4.4.3 — им проверяет админка. */
const ZOD_EMAIL = /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-\.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/

const SAMPLES = [
  'anna@example.com',
  ' anna.k+promo@mail.example.ru ',
  "o'neil@example.co",
  'имя@почта.рф',
  'anna@почта.рф',
  'анна@example.com',
  'anna@mail.ру',
  'anna..k@example.com',
  '.anna@example.com',
  'anna.@example.com',
  'anna@example',
  'anna@example.c',
  'anna@-example.com',
  'anna@exa_mple.com',
  'anna example@mail.ru',
  'anna@@mail.ru',
  '',
]

describe('validEmail: как у админки', () => {
  it('совпадает со схемой админки на всех образцах (после обрезки пробелов)', () => {
    for (const v of SAMPLES) {
      assert.equal(validEmail(v), ZOD_EMAIL.test(v.trim()), JSON.stringify(v))
    }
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
