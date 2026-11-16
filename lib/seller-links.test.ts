/**
 * Instagram и WhatsApp магазина из настроек админки (`contacts.socials`,
 * docs/21 §6) — для «Написать менеджеру» у «Нет в наличии» и для заказа через
 * менеджера (пачка 10г, Т6, Т8). Запуск: `pnpm test`.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { instagramLink, socialLinks, socialList, telegramLink, vkLink, whatsappLink, withMessage } from './seller-links.ts'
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
        telegram: null,
        vk: null,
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
      { instagram: null, whatsapp: null, telegram: null, vk: null },
    )
    assert.equal(instagramLink('ftp://instagram.com/x'), null)
    assert.equal(telegramLink('javascript:alert(1)//t.me/x'), null)
  })

  it('чужой хост с похожим именем — не наш', () => {
    assert.equal(instagramLink('https://instagram.com.evil.example/x'), null)
    assert.equal(whatsappLink('https://wa.me.evil.example/7900'), null)
    assert.equal(telegramLink('https://t.me.evil.example/glass_shop'), null)
    assert.equal(vkLink('https://vk.com.evil.example/glass'), null)
  })

  it('мусор вместо списка и пустой список — ничего', () => {
    for (const raw of [undefined, null, 'x', {}, [], [null], [{ url: 5 }]]) {
      assert.deepEqual(socialLinks(raw), { instagram: null, whatsapp: null, telegram: null, vk: null })
    }
  })

  it('16: ссылка без аккаунта — не ссылка на магазин: голый instagram.com, wa.me без номера (тестировщик 15.11)', () => {
    // Тестировщик сохранил «https://instagram.com» — на сайте стояла бы ссылка на главную Instagram.
    assert.equal(instagramLink('https://instagram.com'), null)
    assert.equal(instagramLink('https://www.instagram.com/'), null)
    assert.equal(instagramLink('https://instagram.com/p/AbC123/'), null)
    assert.equal(whatsappLink('https://wa.me/'), null)
    assert.equal(whatsappLink('https://api.whatsapp.com/send'), null)
    assert.equal(telegramLink('https://t.me/'), null)
    assert.equal(vkLink('https://vk.com'), null)
    // А его же WhatsApp с номером — на сайт.
    assert.deepEqual(socialLinks([
      { type: 'зфывфывфывф', url: 'https://instagram.com' },
      { type: 'ва', url: 'https://wa.me/75551234567' },
    ]), {
      instagram: null,
      whatsapp: { href: 'https://wa.me/75551234567', label: '+75551234567' },
      telegram: null,
      vk: null,
    })
  })

  it('16: WhatsApp — только wa.me и api.whatsapp.com (договор с подсказкой админки)', () => {
    assert.equal(whatsappLink('https://chat.whatsapp.com/AbCdEf'), null)
    assert.equal(whatsappLink('https://whatsapp.com/channel/0029Va'), null)
    assert.equal(whatsappLink('https://api.whatsapp.com/send?phone=79655092049')?.label, '+79655092049')
  })

  it('16 (ревью): номер с «+» — тоже номер (в адресе «+» читается как пробел)', () => {
    assert.equal(whatsappLink('https://api.whatsapp.com/send?phone=+79655092049')?.label, '+79655092049')
    assert.equal(whatsappLink('https://api.whatsapp.com/send?phone=%2B79655092049')?.label, '+79655092049')
    assert.equal(whatsappLink('https://wa.me/+79655092049')?.label, '+79655092049')
  })

  it('16: Telegram — t.me/<имя> и t.me/+<номер>', () => {
    assert.deepEqual(telegramLink('https://t.me/glass_shop'), { href: 'https://t.me/glass_shop', label: '@glass_shop' })
    assert.equal(telegramLink('https://t.me/+79655092049')?.label, '+79655092049')
    // Короче пяти знаков имён в Telegram нет; приглашение в группу — не аккаунт магазина.
    assert.equal(telegramLink('https://t.me/abc'), null)
    assert.equal(telegramLink('https://t.me/joinchat/AbCdEf'), null)
    assert.equal(telegramLink('https://t.me/s/glass_shop'), null)
  })

  it('16: ВКонтакте — vk.com и vk.ru, подпись — адрес без протокола', () => {
    assert.deepEqual(vkLink('https://vk.com/glass_owm'), { href: 'https://vk.com/glass_owm', label: 'vk.com/glass_owm' })
    assert.deepEqual(vkLink('https://www.vk.ru/club123/'), { href: 'https://www.vk.ru/club123/', label: 'vk.ru/club123' })
    assert.equal(vkLink('https://vk.com/wall-1_2/x'), null)
  })

  it('16: в любом порядке и с любой подписью типа — первая ссылка каждой площадки', () => {
    const got = socialLinks([
      { type: 'вк', url: 'https://vk.ru/glass_owm' },
      { type: 'тг', url: 'https://t.me/glass_shop' },
      { type: 'тг2', url: 'https://t.me/other_shop' },
      { type: 'инста', url: 'https://instagram.com/glass.eyelashes' },
    ])
    assert.equal(got.vk?.label, 'vk.ru/glass_owm')
    assert.equal(got.telegram?.label, '@glass_shop')
    assert.equal(got.instagram?.label, '@glass.eyelashes')
    assert.equal(got.whatsapp, null)
  })
})

describe('socialList — соцсети в подвале: из админки, по порядку, с названием площадки', () => {
  const ig = { href: 'https://instagram.com/a.b', label: '@a.b' }
  const wa = { href: 'https://wa.me/7900', label: '+7900' }
  const tg = { href: 'https://t.me/glass_shop', label: '@glass_shop' }
  const vk = { href: 'https://vk.com/glass', label: 'vk.com/glass' }
  it('порядок постоянный, пустых нет', () => {
    assert.deepEqual(
      socialList({ instagram: ig, whatsapp: null, telegram: tg, vk }).map((s) => [s.kind, s.name, s.href]),
      [
        ['instagram', 'Instagram', ig.href],
        ['telegram', 'Telegram', tg.href],
        ['vk', 'VK', vk.href],
      ],
    )
    assert.deepEqual(socialList({ instagram: null, whatsapp: wa, telegram: null, vk: null }).map((s) => s.kind), ['whatsapp'])
    assert.deepEqual(socialList({ instagram: null, whatsapp: null, telegram: null, vk: null }), [])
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
  it('Instagram бренда из SOCIAL, WhatsApp, Telegram и VK без настроек не выдумываем', () => {
    assert.deepEqual(SELLER.instagram, instagramLink(SOCIAL[0].href))
    assert.equal(SELLER.whatsapp, null)
    assert.equal(SELLER.telegram, null)
    assert.equal(SELLER.vk, null)
  })
})
