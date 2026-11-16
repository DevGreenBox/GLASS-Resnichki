/**
 * «Написать о возврате»: письмо продавцу и то же письмо текстом — для тех, у
 * кого `mailto:` ничего не открывает (Chrome без почтовой программы, замечание
 * тестировщика 15.11). Запуск: `pnpm test`.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { returnLetter } from './return-mail.ts'
import { CONTENT } from './content.ts'
import { LOCALES } from './i18n.ts'

describe('returnLetter', () => {
  const r = CONTENT.ru.info.returns
  it('номер последнего заказа — в теме и в заготовке', () => {
    const l = returnLetter(r, 'shop@example.com', 'GL-25-0001')
    assert.equal(l.subject, 'Возврат по заказу GL-25-0001')
    assert.match(l.body, /Номер заказа: GL-25-0001/)
    assert.equal(l.href, `mailto:shop@example.com?subject=${encodeURIComponent(l.subject)}&body=${encodeURIComponent(l.body)}`)
  })
  it('номера нет — тема без хвоста', () => {
    assert.equal(returnLetter(r, 'shop@example.com', '').subject, 'Возврат по заказу')
  })
  it('текст для копирования — адрес, тема и заготовка: вставить в любую почту', () => {
    const l = returnLetter(r, 'shop@example.com', 'GL-1')
    assert.ok(l.text.startsWith('shop@example.com\n'))
    assert.ok(l.text.includes(l.subject))
    assert.ok(l.text.endsWith(l.body))
  })
  it('у каждого языка есть подсказка и кнопки копирования', () => {
    for (const lang of LOCALES) {
      const t = CONTENT[lang].info.returns
      for (const k of ['noMail', 'copyAddress', 'copyLetter', 'copied', 'copyFailed'] as const) assert.ok(t[k]?.trim(), `${lang}.${k}`)
    }
  })
})
