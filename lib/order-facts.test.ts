/**
 * Факты заказа с пачек 10а–10в админки (docs/21 §2, `GET /orders/:number`):
 * поздние деньги, оплата на проверке, причина отмены, адрес и трек доставки.
 * Порядок проверки — как в контракте: `latePayment` → `paymentUnderReview` →
 * статусы с `cancelReason`. Запуск: `pnpm test`.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { CONTENT } from './content.ts'
import {
  CDEK_TRACK_URL,
  arrangedNoteOf,
  closedOffers,
  deliveryMethod,
  deliveryStatusShown,
  deliveryTrouble,
  deliveryTroubleText,
  doneLeadShown,
  doneTitle,
  headlineStatus,
  orderDeliveryOf,
  orderCountryOf,
  orderFactsOf,
  orderSituation,
  payCellOf,
  trackView,
} from './order-facts.ts'

type Order = Parameters<typeof orderSituation>[0] & Parameters<typeof trackView>[0]

const order = (o: Partial<Order> = {}): Order => ({
  status: 'new',
  paymentStatus: 'pending',
  paymentMethod: 'card',
  deliveryStatus: 'pending',
  delivery: { type: 'courier', city: 'Москва', track: null },
  ...o,
})

describe('страна заказа: из админки, иначе — из браузера (ревью второго круга, мелочь 2)', () => {
  it('на границе — код ISO прописными', () => {
    assert.equal(orderFactsOf({ country: 'GE' }).country, 'GE')
    assert.equal(orderFactsOf({ country: ' kz ' }).country, 'KZ')
  })
  it('null и мусор — «страна не записана»', () => {
    assert.equal(orderFactsOf({ country: null }).country, null)
    assert.equal(orderFactsOf({ country: 'OTHER' }).country, null)
    assert.equal(orderFactsOf({ country: 42 }).country, null)
  })
  it('поля нет — админка старее: и в заказе его нет', () => {
    assert.equal('country' in orderFactsOf({}), false)
  })
  it('страна админки важнее браузера: письмо открыли на другом устройстве', () => {
    assert.equal(orderCountryOf('GE', null), 'GE')
    assert.equal(orderCountryOf('GE', 'KZ'), 'GE')
  })
  it('страны в заказе нет или админка старее — как раньше, страна из браузера', () => {
    assert.equal(orderCountryOf(null, 'KZ'), 'KZ')
    assert.equal(orderCountryOf(undefined, 'KZ'), 'KZ')
    assert.equal(orderCountryOf(undefined, null), null)
  })
})

describe('«по договорённости» с номером: от ответа админки до строки на странице (ревью второго круга, мелочь 7)', () => {
  const fromAdmin = (delivery: unknown) => order({ paymentStatus: 'paid', delivery: orderDeliveryOf(delivery) })
  it('номер менеджера доезжает и показывается без ссылки на СДЭК', () => {
    assert.deepEqual(trackView(fromAdmin({ type: 'courier', arranged: true, track: 'RA123456789RU' })), {
      kind: 'plain',
      number: 'RA123456789RU',
    })
  })
  it('номера нет — строки нет: не обещаем трек СДЭК', () => {
    assert.equal(trackView(fromAdmin({ type: 'courier', arranged: true, track: null })), null)
  })
  it('заказ со СДЭК — по-прежнему ссылкой', () => {
    const got = trackView(fromAdmin({ type: 'courier', track: '1020' }))
    assert.equal(got?.kind, 'link')
  })
})

describe('orderFactsOf — разбор добавочных полей на границе', () => {
  it('знакомые значения — как есть', () => {
    assert.deepEqual(orderFactsOf({ latePayment: 'refund_pending', paymentUnderReview: true, cancelReason: 'shop' }), {
      latePayment: 'refund_pending',
      paymentUnderReview: true,
      cancelReason: 'shop',
    })
    assert.equal(orderFactsOf({ latePayment: 'kept' }).latePayment, 'kept')
    assert.equal(orderFactsOf({ latePayment: 'refunded' }).latePayment, 'refunded')
    assert.equal(orderFactsOf({ cancelReason: 'unpaid_timeout' }).cancelReason, 'unpaid_timeout')
  })

  it('незнакомое и мусор — как «нет»: null и false, а не текст в разметку', () => {
    const f = orderFactsOf({ latePayment: 'whatever', paymentUnderReview: 'yes', cancelReason: 42 })
    assert.equal(f.latePayment, null)
    assert.equal(f.paymentUnderReview, false)
    assert.equal(f.cancelReason, null)
    // `constructor` — не значение из списка, хоть и есть у любого объекта.
    assert.equal(orderFactsOf({ latePayment: 'constructor' }).latePayment, null)
  })

  it('поля причины нет вовсе — админка старее 10а: поля нет и у нас (прежний разбор)', () => {
    const f = orderFactsOf({})
    assert.equal(f.latePayment, null)
    assert.equal(f.paymentUnderReview, false)
    assert.equal('cancelReason' in f, false)
    // null — админка ответила «причина неизвестна»: поле есть.
    assert.equal(orderFactsOf({ cancelReason: null }).cancelReason, null)
    assert.equal('cancelReason' in orderFactsOf({ cancelReason: null }), true)
  })
})

describe('orderDeliveryOf — доставка заказа (С-4, Н8)', () => {
  it('адрес, пункт выдачи, тип пункта и трек', () => {
    assert.deepEqual(
      orderDeliveryOf({
        type: 'pvz',
        typeLabel: 'ПВЗ',
        city: 'Москва',
        address: 'ул. Ленина, 10',
        pvzCode: 'MSK123',
        pointType: 'POSTAMAT',
        track: '1234567890',
      }),
      {
        type: 'pvz',
        typeLabel: 'ПВЗ',
        city: 'Москва',
        address: 'ул. Ленина, 10',
        pvzCode: 'MSK123',
        pointType: 'POSTAMAT',
        track: '1234567890',
      },
    )
  })

  it('пустые строки и мусор — null; доставки нет вовсе — пустая', () => {
    assert.deepEqual(orderDeliveryOf({ type: 'courier', city: ' ', address: '', pvzCode: 7, pointType: 'X', track: '  ' }), {
      type: 'courier',
      typeLabel: '',
      city: null,
      address: null,
      pvzCode: null,
      pointType: null,
      track: null,
    })
    assert.deepEqual(orderDeliveryOf(undefined), {
      type: '',
      typeLabel: '',
      city: null,
      address: null,
      pvzCode: null,
      pointType: null,
      track: null,
    })
  })

  it('трек и адрес — без пробелов по краям; трек длиннее 64 знаков — не трек', () => {
    assert.equal(orderDeliveryOf({ track: ' 10209867 ' }).track, '10209867')
    assert.equal(orderDeliveryOf({ track: '1'.repeat(65) }).track, null)
    assert.equal(orderDeliveryOf({ address: '  Тверская, 1 ' }).address, 'Тверская, 1')
  })
})

describe('orderSituation — порядок проверки: поздние деньги → проверка → статусы', () => {
  it('деньги после отмены — не «оплата не поступила, оформите заново» (Т1)', () => {
    const base = { status: 'cancelled', paymentStatus: 'pending', cancelReason: 'unpaid_timeout' as const }
    assert.deepEqual(orderSituation(order({ ...base, latePayment: 'refund_pending' })), { kind: 'closed', closed: 'lateRefund' })
    assert.deepEqual(orderSituation(order({ ...base, latePayment: 'refunded' })), { kind: 'closed', closed: 'lateRefunded' })
    assert.deepEqual(orderSituation(order({ ...base, latePayment: 'kept' })), { kind: 'closed', closed: 'lateKept' })
    // Возвращённый заказ с поздними деньгами — так же.
    assert.deepEqual(orderSituation(order({ status: 'refunded', paymentStatus: 'failed', latePayment: 'refund_pending' })), {
      kind: 'closed',
      closed: 'lateRefund',
    })
  })

  it('поздние деньги важнее проверки и причины отмены', () => {
    assert.deepEqual(
      orderSituation(order({ status: 'cancelled', latePayment: 'kept', paymentUnderReview: true, cancelReason: 'shop' })),
      { kind: 'closed', closed: 'lateKept' },
    )
  })

  it('поздние деньги у открытого заказа — не верим (контракт: у открытого всегда null)', () => {
    assert.deepEqual(orderSituation(order({ latePayment: 'refund_pending' })), { kind: 'open' })
  })

  it('оплата на проверке — без «Оплатить» и без опроса (Н1)', () => {
    assert.deepEqual(orderSituation(order({ paymentUnderReview: true })), { kind: 'review' })
    assert.deepEqual(orderSituation(order({ paymentStatus: 'failed', paymentUnderReview: true })), { kind: 'review' })
    // Уже оплачен или закрыт — признак не действует.
    assert.deepEqual(orderSituation(order({ paymentStatus: 'paid', paymentUnderReview: true })), { kind: 'open' })
    assert.deepEqual(orderSituation(order({ status: 'cancelled', paymentUnderReview: true, cancelReason: 'shop' })), {
      kind: 'closed',
      closed: 'shop',
    })
  })

  it('причина отмены вместо «любая отмена = не оплачено» (Н10)', () => {
    const cxl = (o: Partial<Order>) => orderSituation(order({ status: 'cancelled', ...o }))
    assert.deepEqual(cxl({ cancelReason: 'unpaid_timeout' }), { kind: 'closed', closed: 'unpaid' })
    assert.deepEqual(cxl({ cancelReason: 'shop' }), { kind: 'closed', closed: 'shop' })
    // Причина неизвестна (старая запись) — нейтрально.
    assert.deepEqual(cxl({ cancelReason: null }), { kind: 'closed', closed: 'plain' })
    // Заказ «счётом», отменён магазином — тоже «отменил магазин».
    assert.deepEqual(cxl({ paymentMethod: 'invoice', cancelReason: 'shop' }), { kind: 'closed', closed: 'shop' })
    assert.deepEqual(cxl({ paymentMethod: 'invoice', cancelReason: null }), { kind: 'closed', closed: 'plain' })
  })

  it('поля причины нет (админка старее 10а) — прежний разбор по способу оплаты', () => {
    assert.deepEqual(orderSituation(order({ status: 'cancelled' })), { kind: 'closed', closed: 'unpaid' })
    assert.deepEqual(orderSituation(order({ status: 'cancelled', paymentMethod: 'invoice' })), {
      kind: 'closed',
      closed: 'plain',
    })
  })

  it('деньги у магазина или возвращены — это важнее причины', () => {
    assert.deepEqual(orderSituation(order({ status: 'cancelled', paymentStatus: 'paid', cancelReason: 'shop' })), {
      kind: 'closed',
      closed: 'refund',
    })
    assert.deepEqual(orderSituation(order({ status: 'cancelled', paymentStatus: 'refunded', cancelReason: 'shop' })), {
      kind: 'closed',
      closed: 'refunded',
    })
    assert.deepEqual(orderSituation(order({ status: 'refunded', paymentStatus: 'paid' })), {
      kind: 'closed',
      closed: 'returnRefund',
    })
    assert.deepEqual(orderSituation(order({ status: 'refunded', paymentStatus: 'refunded' })), {
      kind: 'closed',
      closed: 'returnRefunded',
    })
  })

  it('открытый заказ — прежний разбор оплаты', () => {
    assert.deepEqual(orderSituation(order()), { kind: 'open' })
    assert.deepEqual(orderSituation(order({ paymentStatus: 'paid', status: 'paid' })), { kind: 'open' })
  })
})

describe('closedOffers — что под текстом закрытого заказа', () => {
  it('деньги ещё у магазина или решение за ним — контакты', () => {
    for (const k of ['refund', 'returnRefund', 'shop', 'lateRefund', 'lateKept'] as const) {
      assert.equal(closedOffers(k).contacts, true, k)
    }
    for (const k of ['unpaid', 'plain', 'refunded', 'returnRefunded', 'lateRefunded'] as const) {
      assert.equal(closedOffers(k).contacts, false, k)
    }
  })

  it('деньги пришли после отмены и ещё у магазина — без «Оформить заново»: иначе вторая оплата', () => {
    assert.equal(closedOffers('lateRefund').reorder, false)
    assert.equal(closedOffers('lateKept').reorder, false)
    for (const k of ['unpaid', 'shop', 'plain', 'refund', 'refunded', 'returnRefund', 'returnRefunded', 'lateRefunded'] as const) {
      assert.equal(closedOffers(k).reorder, true, k)
    }
  })

  it('«резерв снят, можно оформить заново» — только у автоотмены', () => {
    assert.equal(closedOffers('unpaid').note, true)
    assert.equal(closedOffers('shop').note, false)
    assert.equal(closedOffers('plain').note, false)
  })
})

describe('payCellOf — ячейка «Оплата» в лад с блоком над ней', () => {
  it('поздние деньги и проверка — свои подписи, а не «Ожидает»', () => {
    const cell = (o: Partial<Order>) => payCellOf(order(o), orderSituation(order(o)))
    assert.equal(cell({ status: 'cancelled', latePayment: 'refund_pending' }), 'refundDue')
    assert.equal(cell({ status: 'cancelled', latePayment: 'refunded' }), 'refunded')
    assert.equal(cell({ status: 'cancelled', latePayment: 'kept' }), 'kept')
    assert.equal(cell({ paymentUnderReview: true }), 'review')
  })

  it('прочее — как раньше (`paymentCell`)', () => {
    const cell = (o: Partial<Order>) => payCellOf(order(o), orderSituation(order(o)))
    assert.equal(cell({ status: 'cancelled', paymentStatus: 'paid' }), 'refundDue')
    assert.equal(cell({ status: 'cancelled', paymentStatus: 'refunded' }), 'refunded')
    assert.equal(cell({ status: 'cancelled', cancelReason: 'shop' }), null)
    assert.equal(cell({}), null)
  })
})

describe('headlineStatus — крупный статус не «Новый» у оплаченного и доставленного (Н8)', () => {
  const head = (o: Partial<Order>) => headlineStatus(order(o))
  it('оплата и доставка двигают крупный статус вперёд', () => {
    assert.equal(head({ status: 'new', paymentStatus: 'paid' }), 'paid')
    assert.equal(head({ status: 'new', paymentStatus: 'paid', deliveryStatus: 'in_transit' }), 'shipped')
    assert.equal(head({ status: 'new', paymentStatus: 'paid', deliveryStatus: 'delivered' }), 'delivered')
    assert.equal(head({ status: 'awaiting_payment', paymentStatus: 'paid' }), 'paid')
  })

  it('статус заказа впереди — он и остаётся', () => {
    assert.equal(head({ status: 'packed', paymentStatus: 'paid' }), 'packed')
    assert.equal(head({ status: 'completed', paymentStatus: 'paid', deliveryStatus: 'delivered' }), 'completed')
    assert.equal(head({ status: 'shipped', deliveryStatus: 'registered' }), 'shipped')
  })

  it('без оплаты, отменённый, возвращённый и незнакомый — как есть', () => {
    assert.equal(head({ status: 'new' }), 'new')
    assert.equal(head({ status: 'new', paymentStatus: 'authorized' }), 'new')
    assert.equal(head({ status: 'cancelled', paymentStatus: 'paid', deliveryStatus: 'delivered' }), 'cancelled')
    assert.equal(head({ status: 'refunded', deliveryStatus: 'returned' }), 'refunded')
    assert.equal(head({ status: 'on_hold', paymentStatus: 'paid' }), 'on_hold')
    // Посылка вернулась — вперёд статус не двигает.
    assert.equal(head({ status: 'paid', paymentStatus: 'paid', deliveryStatus: 'returned' }), 'paid')
  })
})

describe('trackView — трек ссылкой на СДЭК или «номер появится» (Н8, 10в)', () => {
  const pvz = { type: 'pvz', city: 'Москва', track: null }
  it('трек есть — ссылкой на отслеживание СДЭК, номер в адресе закодирован', () => {
    assert.deepEqual(trackView(order({ delivery: { ...pvz, track: '1020 98/67' } })), {
      kind: 'link',
      number: '1020 98/67',
      href: `${CDEK_TRACK_URL}1020%2098%2F67`,
    })
    assert.equal(CDEK_TRACK_URL, 'https://www.cdek.ru/ru/tracking?order_id=')
  })

  it('трека нет, накладная ещё не создана или без номера — «номер появится» у оплаченного или оплаты при получении', () => {
    assert.deepEqual(trackView(order({ paymentStatus: 'paid', delivery: pvz })), { kind: 'soon' })
    assert.deepEqual(trackView(order({ paymentStatus: 'paid', deliveryStatus: 'registered', delivery: pvz })), {
      kind: 'soon',
    })
    assert.deepEqual(trackView(order({ paymentMethod: 'cod' })), { kind: 'soon' })
    assert.deepEqual(trackView(order({ paymentMethod: 'cod', deliveryStatus: '' })), { kind: 'soon' })
  })

  it('заказ уже отгружен, доставлен или завершён: «номер появится» не ждать, строки нет (ревью, мелочь 3)', () => {
    for (const status of ['shipped', 'delivered', 'completed']) {
      assert.equal(trackView(order({ status, paymentStatus: 'paid', delivery: pvz })), null, status)
      assert.equal(trackView(order({ status, paymentStatus: 'paid', deliveryStatus: 'registered', delivery: pvz })), null, status)
    }
    assert.deepEqual(trackView(order({ status: 'packed', paymentStatus: 'paid', delivery: pvz })), { kind: 'soon' })
  })

  it('не оплачен онлайн, на проверке, закрыт, самовывоз или посылка уже в пути без номера — строки нет', () => {
    assert.equal(trackView(order()), null)
    assert.equal(trackView(order({ paymentUnderReview: true })), null)
    assert.equal(trackView(order({ status: 'cancelled', paymentStatus: 'paid' })), null)
    assert.equal(trackView(order({ paymentMethod: 'cod', delivery: { type: 'pickup', city: null, track: null } })), null)
    assert.equal(trackView(order({ paymentStatus: 'paid', deliveryStatus: 'in_transit' })), null)
  })
})

describe('deliveryMethod — способ доставки словами витрины, а не подписью админки', () => {
  it('курьер, пункт, постамат, самовывоз; незнакомый — null', () => {
    assert.equal(deliveryMethod({ type: 'courier' }), 'courier')
    assert.equal(deliveryMethod({ type: 'pvz' }), 'pvz')
    assert.equal(deliveryMethod({ type: 'pvz', pointType: 'PVZ' }), 'pvz')
    assert.equal(deliveryMethod({ type: 'pvz', pointType: 'POSTAMAT' }), 'postamat')
    assert.equal(deliveryMethod({ type: 'pickup' }), 'pickup')
    assert.equal(deliveryMethod({ type: 'drone' }), null)
    assert.equal(deliveryMethod({ type: '' }), null)
  })
})

describe('arrangedNoteOf — текст под доставкой по договорённости (ревью, мелочь 3)', () => {
  const arranged = { ...order().delivery, type: 'courier', arranged: true, track: '' }
  const of = (over: Partial<Order>) => arrangedNoteOf(order({ paymentStatus: 'paid', delivery: arranged, ...over }))
  it('заказ в работе: менеджер согласует', () => {
    assert.equal(of({ status: 'paid' }), 'arrangedNote')
    assert.equal(of({ status: 'packed' }), 'arrangedNote')
  })
  it('отгружен, доставлен, завершён: обещания «согласует» больше нет', () => {
    for (const status of ['shipped', 'delivered', 'completed']) assert.equal(of({ status }), 'arrangedDoneNote', status)
    assert.equal(of({ status: 'paid', deliveryStatus: 'in_transit' }), 'arrangedDoneNote')
    assert.equal(of({ status: 'paid', deliveryStatus: 'delivered' }), 'arrangedDoneNote')
  })
  it('номер есть: текст про номер', () => {
    assert.equal(of({ status: 'shipped', delivery: { ...arranged, track: 'X1' } }), 'arrangedTrackNote')
  })
  it('новый текст есть на всех языках и ничего не обещает', () => {
    for (const lang of ['ru', 'en', 'ar'] as const) {
      const text = CONTENT[lang].checkout.status.arrangedDoneNote
      assert.ok(text.length > 20)
      assert.doesNotMatch(text, /согласует|will arrange|سيتّفق/)
    }
  })
})

describe('deliveryTroubleText — что сказать об отменённой отправке (ревью, мелочь 7)', () => {
  it('заказ не оплачен: отдельный текст, чтобы не платить за то, что сейчас никто не повезёт', () => {
    assert.equal(deliveryTroubleText(order({ deliveryStatus: 'cancelled' })), 'deliveryCancelledUnpaid')
    assert.equal(deliveryTroubleText(order({ deliveryStatus: 'cancelled', paymentStatus: 'failed' })), 'deliveryCancelledUnpaid')
  })
  it('текст не велит ждать: отменил магазин, написать менеджеру по контактам рядом, иначе автоотмена (ревью, С-2)', () => {
    const want = {
      ru: [/Магазин отменил/, /менеджеру/, /контактам ниже/, /отмениться автоматически/],
      en: [/shop cancelled/, /manager/, /contacts below/, /cancelled automatically/],
      ar: [/ألغى المتجر/, /راسلي المدير/, /جهات الاتصال أدناه/, /تلقائياً/],
    } as const
    const stale = { ru: /Платить пока не нужно/, en: /No need to pay/, ar: /لا داعي للدفع/ } as const
    for (const lang of ['ru', 'en', 'ar'] as const) {
      const text = CONTENT[lang].checkout.status.deliveryCancelledUnpaid
      for (const re of want[lang]) assert.match(text, re)
      assert.doesNotMatch(text, stale[lang])
    }
  })
  it('заказ оплачен или без онлайн-оплаты: прежний текст', () => {
    assert.equal(deliveryTroubleText(order({ deliveryStatus: 'cancelled', paymentStatus: 'paid' })), 'deliveryCancelled')
    assert.equal(deliveryTroubleText(order({ deliveryStatus: 'cancelled', paymentMethod: 'cod' })), 'deliveryCancelled')
  })
  it('посылка возвращается: текст один, он и так зовёт написать магазину', () => {
    assert.equal(deliveryTroubleText(order({ deliveryStatus: 'returned' })), 'deliveryReturned')
    assert.equal(deliveryTroubleText(order({ deliveryStatus: 'returned', paymentStatus: 'paid' })), 'deliveryReturned')
  })
  it('с доставкой всё в порядке или заказ закрыт: текста нет', () => {
    assert.equal(deliveryTroubleText(order()), null)
    assert.equal(deliveryTroubleText(order({ status: 'cancelled', deliveryStatus: 'cancelled' })), null)
  })
})

describe('deliveryStatusShown — ячейка «Доставка» там, где статусу есть что сказать (С-4 ревью админки)', () => {
  const pickup = { type: 'pickup', city: null, track: null }
  const arranged = { type: 'courier', city: 'Москва', track: null, arranged: true }

  it('самовывоз: посылки нет, статус доставки не ведут — ячейки нет ни до, ни после выдачи', () => {
    for (const status of ['new', 'paid', 'shipped', 'delivered', 'completed']) {
      assert.equal(deliveryStatusShown(order({ status, delivery: pickup })), false, status)
    }
    // Статус кто-то сдвинул руками — посылки всё равно нет, а беду скажет `deliveryTrouble`.
    assert.equal(deliveryStatusShown(order({ status: 'completed', deliveryStatus: 'delivered', delivery: pickup })), false)
  })

  it('по договорённости: накладной нет, и «Ожидает» стояло бы вечно; менеджер сдвинул статус — он виден', () => {
    assert.equal(deliveryStatusShown(order({ status: 'paid', delivery: arranged })), false)
    assert.equal(deliveryStatusShown(order({ status: 'completed', delivery: arranged })), false)
    assert.equal(deliveryStatusShown(order({ status: 'shipped', deliveryStatus: 'in_transit', delivery: arranged })), true)
    assert.equal(deliveryStatusShown(order({ status: 'delivered', deliveryStatus: 'delivered', delivery: arranged })), true)
  })

  it('курьер и пункт: открытый заказ ждёт отправки — «Ожидает» правда', () => {
    assert.equal(deliveryStatusShown(order()), true)
    assert.equal(deliveryStatusShown(order({ status: 'paid', delivery: { type: 'pvz', city: 'Москва', track: null } })), true)
    assert.equal(deliveryStatusShown(order({ deliveryStatus: 'registered' })), true)
    assert.equal(deliveryStatusShown(order({ status: 'shipped', deliveryStatus: 'in_transit' })), true)
  })

  it('«Ожидает» рядом с «Отменён» или «Завершён» спорит с заказом — ячейки нет', () => {
    for (const status of ['cancelled', 'refunded', 'shipped', 'delivered', 'completed']) {
      assert.equal(deliveryStatusShown(order({ status })), false, status)
    }
  })

  it('беда с доставкой видна и у закрытого заказа: «Возврат» — факт, а не ожидание', () => {
    assert.equal(deliveryStatusShown(order({ status: 'refunded', deliveryStatus: 'returned' })), true)
    assert.equal(deliveryStatusShown(order({ status: 'cancelled', deliveryStatus: 'cancelled' })), true)
  })

  it('статуса нет вовсе — пустой ячейки нет', () => {
    assert.equal(deliveryStatusShown(order({ deliveryStatus: '' })), false)
  })
})

describe('doneLeadShown — «мы свяжемся, чтобы подтвердить» на «заказ принят» (Т4, Т7)', () => {
  const lead = (online: boolean, o: Partial<Order> | null, hasKey: boolean | null = true) =>
    doneLeadShown({ online, order: o ? order(o) : null, hasKey })

  it('заказ ждёт онлайн-оплаты — обещания нет: над ним «заказ ждёт оплаты» и «Оплатить», а не звонок', () => {
    assert.equal(lead(true, {}), false)
    assert.equal(lead(true, { paymentStatus: 'failed' }), false)
  })

  it('оплачен, при получении, «счётом» — обещание есть', () => {
    assert.equal(lead(true, { paymentStatus: 'paid', status: 'paid' }), true)
    assert.equal(lead(true, { paymentStatus: 'authorized' }), true)
    assert.equal(lead(false, { paymentMethod: 'cod' }), true)
    assert.equal(lead(true, { paymentMethod: 'invoice' }), true)
  })

  it('закрыт или на проверке — нет: там свой текст', () => {
    assert.equal(lead(true, { status: 'cancelled', cancelReason: 'unpaid_timeout' }), false)
    assert.equal(lead(false, { status: 'cancelled', paymentMethod: 'cod' }), false)
    assert.equal(lead(true, { paymentUnderReview: true }), false)
  })

  it('заказ ещё не прочитан: у магазина с онлайн-оплатой — ждём заказ, иначе — сразу, как раньше', () => {
    assert.equal(lead(true, null), false)
    assert.equal(lead(false, null), true)
    // Ключ ещё не прочитан из браузера (сервер, первая отрисовка) — так же.
    assert.equal(lead(false, null, null), true)
  })

  it('ключа к заказу в этом браузере нет — нет и обещания: вместо него «откройте ссылку из письма»', () => {
    assert.equal(lead(false, null, false), false)
    assert.equal(lead(true, null, false), false)
  })
})

describe('Доставка «по договорённости» (сквозная проверка сдачи, С-2)', () => {
  const arranged = { type: 'courier', typeLabel: 'По договорённости', city: null, track: null, arranged: true }
  it('arranged: true — разбирается; без поля или не true — поля нет (админка старее — как раньше)', () => {
    assert.equal(orderDeliveryOf({ type: 'courier', arranged: true }).arranged, true)
    assert.equal('arranged' in orderDeliveryOf({ type: 'courier' }), false)
    assert.equal('arranged' in orderDeliveryOf({ type: 'courier', arranged: 'yes' }), false)
  })
  it('способ — «по договорённости», а не «Курьер СДЭК»', () => {
    assert.equal(deliveryMethod(arranged), 'arranged')
    assert.equal(deliveryMethod({ type: 'courier' }), 'courier')
  })
  it('обещания трека СДЭК нет; номер, если менеджер его дал, — без ссылки на СДЭК', () => {
    assert.equal(trackView(order({ paymentStatus: 'paid', delivery: arranged })), null)
    assert.deepEqual(trackView(order({ paymentStatus: 'paid', delivery: { ...arranged, track: 'RA123456789RU' } })), {
      kind: 'plain',
      number: 'RA123456789RU',
    })
  })
})

describe('deliveryTrouble: посылка вернулась или отправка отменена (поиск тупиков 09.11)', () => {
  it('заказ открыт, доставка «Возврат» или «Отменена» — сказать словами и дать контакты', () => {
    assert.equal(deliveryTrouble(order({ paymentStatus: 'paid', deliveryStatus: 'returned' })), 'returned')
    assert.equal(deliveryTrouble(order({ paymentStatus: 'paid', deliveryStatus: 'cancelled' })), 'cancelled')
  })
  it('заказ закрыт — у него свой блок, второго не нужно', () => {
    assert.equal(deliveryTrouble(order({ status: 'cancelled', deliveryStatus: 'cancelled' })), null)
    assert.equal(deliveryTrouble(order({ status: 'refunded', deliveryStatus: 'returned' })), null)
  })
  it('в остальных статусах доставки сказать нечего', () => {
    for (const deliveryStatus of ['', 'pending', 'registered', 'in_transit', 'delivered']) {
      assert.equal(deliveryTrouble(order({ deliveryStatus })), null, deliveryStatus)
    }
  })
})

describe('16: doneTitle — заголовок «заказ принят» только там, где это может быть правдой', () => {
  it('ключа к заказу в браузере нет — не «заказ принят» (тестировщик: done?number=<выдуманный>)', () => {
    assert.equal(doneTitle({ cancelled: false, hasKey: false }), 'noKey')
  })
  it('отменён — «заказ отменён»', () => {
    assert.equal(doneTitle({ cancelled: true, hasKey: true }), 'cancelled')
  })
  it('ключ есть или ещё не прочитан (сервер, первая отрисовка) — «заказ принят»', () => {
    assert.equal(doneTitle({ cancelled: false, hasKey: true }), 'accepted')
    assert.equal(doneTitle({ cancelled: false, hasKey: null }), 'accepted')
  })
})
