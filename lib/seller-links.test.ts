/**
 * Instagram и WhatsApp магазина из настроек админки (`contacts.socials`,
 * docs/21 §6) — для «Написать менеджеру» у «Нет в наличии» и для заказа через
 * менеджера (пачка 10г, Т6, Т8). Запуск: `pnpm test`.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { instagramLink, socialLinks, whatsappLink, withMessage } from './seller-links.ts'
import { SELLER, SOCIAL } from './content.ts'

describe('socialLinks — Instagram и WhatsApp из списка соцсетей админки', () => {
  it('находит по адресу, подпись — ник и номер', () => {
    assert.deepEqual(
      socialLinks([
        { type: 'Instagram', url: 'https://www.instagram.com/glass.eyelashes/' },
        { type: 'WhatsApp', url: 'https://wa.me/79655092049' },
      ]),
      {
        instagram: { href: 'https://www.instagram.com/glass.eyelashes/', label: '@glass.eyelashes' },
        whatsapp: { href: 'https://wa.me/79655092049', label: '+79655092049' },
      },
    )
  })

  it('подпись типа не решает: решает адрес (тип в админке — свободный текст)', () => {
    const got = socialLinks([
      { type: 'инста', url: 'https://instagram.com/glass.eyelashes' },
      { type: 'Ватсап', url: 'https://api.whatsapp.com/send?phone=79655092049' },
      { type: 'Instagram', url: 'https://linktr.ee/glass' },
    ])
    assert.equal(got.instagram?.label, '@glass.eyelashes')
    assert.equal(got.whatsapp?.label, '+79655092049')
  })

  it('не http(s) — не ссылка: javascript: и data: не попадают в разметку', () => {
    assert.deepEqual(
      socialLinks([
        { type: 'Instagram', url: 'javascript:alert(1)//instagram.com' },
        { type: 'WhatsApp', url: 'data:text/html,wa.me' },
      ]),
      { instagram: null, whatsapp: null },
    )
    assert.equal(instagramLink('ftp://instagram.com/x'), null)
  })

  it('чужой хост с похожим именем — не наш', () => {
    assert.equal(instagramLink('https://instagram.com.evil.example/x'), null)
    assert.equal(whatsappLink('https://wa.me.evil.example/7900'), null)
  })

  it('мусор вместо списка и пустой список — ничего', () => {
    for (const raw of [undefined, null, 'x', {}, [], [null], [{ url: 5 }]]) {
      assert.deepEqual(socialLinks(raw), { instagram: null, whatsapp: null })
    }
  })

  it('ник не читается (вложенный путь, пусто) — подпись по названию площадки', () => {
    assert.equal(instagramLink('https://www.instagram.com/')?.label, 'Instagram')
    assert.equal(whatsappLink('https://chat.whatsapp.com/AbCdEf')?.label, 'WhatsApp')
  })
})

describe('withMessage — готовый текст в WhatsApp и в тему письма', () => {
  it('wa.me и api.whatsapp.com — с text, прочее — как есть', () => {
    assert.equal(withMessage('https://wa.me/79655092049', 'Нет в наличии: A'), `https://wa.me/79655092049?text=${encodeURIComponent('Нет в наличии: A')}`)
    assert.match(withMessage('https://api.whatsapp.com/send?phone=7965', 'x y'), /phone=7965&text=x(\+|%20)y$/)
    assert.equal(withMessage('https://chat.whatsapp.com/AbC', 'x'), 'https://chat.whatsapp.com/AbC')
  })
})

describe('SELLER — запасной Instagram тот же, что в подвале', () => {
  it('Instagram бренда из SOCIAL, WhatsApp без настроек не выдумываем', () => {
    assert.deepEqual(SELLER.instagram, instagramLink(SOCIAL[0].href))
    assert.equal(SELLER.whatsapp, null)
  })
})
