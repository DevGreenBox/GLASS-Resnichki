/**
 * Что сказать о заказе покупательнице — по фактам, которые с пачек 10а–10в
 * отдаёт админка в `GET /orders/:number` (docs/21 §2 админки, правила —
 * `lib/storefront/order-facts.ts` там же).
 *
 * Раньше витрина судила только по статусам, и это давало тупики:
 *
 *   • Т1 — магазин отменил заказ вручную, а ссылка Продамуса ещё жила, и
 *     покупательница заплатила. Статусы прежние (`cancelled` + `pending`), и
 *     витрина писала «оплата не поступила, оформите заново» — так платили
 *     второй раз. Теперь `latePayment`: «деньги пришли после отмены — вернём»
 *     (`refund_pending`), «вернули» (`refunded`) или «учтены в новом заказе»
 *     (`kept`) — с контактами и без «Оформить заново», пока деньги у магазина;
 *   • Н1 — деньги пришли, но не сошлись (сумма, валюта) и ждут решения
 *     магазина, а заказ «ждёт оплаты» с кнопкой «Оплатить». Теперь
 *     `paymentUnderReview`: «оплата на проверке, повторно платить не нужно»,
 *     без кнопки и без опроса «статус обновится сам» (вторую ссылку админка
 *     всё равно не выдаст, 409);
 *   • Н10 — любая отмена онлайн-заказа читалась «оплата не поступила». Теперь
 *     `cancelReason`: автоотмена (`unpaid_timeout`) — «оплата не поступила» и
 *     оформить заново; магазин (`shop`) — «отменён магазином» и контакты;
 *     `null` (старая запись) — нейтральное «Заказ отменён». Поля нет вовсе —
 *     админка старее 10а: прежний разбор по способу оплаты (`cancelKind`);
 *   • С-4 — «проверьте адрес ниже», а ниже был только город. Теперь адрес,
 *     пункт выдачи и способ доставки (`delivery.address`, `pvzCode`,
 *     `pointType`);
 *   • Н8 — у оплаченного и доставленного заказа крупно стояло «Новый» (статус
 *     заказа админка двигает руками, а оплату и доставку — сама), трек был без
 *     ссылки и до 10в не приходил вовсе. Теперь крупный статус — самый
 *     дальний из трёх (`headlineStatus`), трек — ссылкой на отслеживание СДЭК,
 *     а пока номера нет — «номер появится, когда служба доставки его присвоит».
 *
 * Порядок проверки — как велит контракт: `latePayment` → `paymentUnderReview`
 * → статусы с `cancelReason` (`orderSituation`).
 *
 * Модуль без сети и без секретов: его читают ручка витрины (разбор ответа
 * админки на границе) и браузер (страница заказа и «заказ принят»).
 */

import { isPayable, type OrderState } from './checkout.ts'
import { cancelKind, paymentCell, paymentCountry } from './checkout-pay.ts'

/** Деньги пришли за уже закрытый заказ — и что с ними решил магазин. */
export const LATE_PAYMENTS = ['refund_pending', 'refunded', 'kept'] as const
export type LatePayment = (typeof LATE_PAYMENTS)[number]

/** Почему заказ отменён: автоотмена без оплаты или магазин. */
export const CANCEL_REASONS = ['unpaid_timeout', 'shop'] as const
export type CancelReason = (typeof CANCEL_REASONS)[number]

/** Пункт выдачи с сотрудником или постамат. */
export type PointType = 'PVZ' | 'POSTAMAT'

export type OrderFacts = {
  latePayment: LatePayment | null
  paymentUnderReview: boolean
  /**
   * `null` — админка ответила «причина неизвестна» (старая запись). Поля нет
   * — админка старее 10а: витрина судит, как раньше, по способу оплаты.
   */
  cancelReason?: CancelReason | null
  /**
   * Страна заказа, код ISO (ревью второго круга, мелочь 2); `null` — не записана.
   * Поля нет — админка старее: страну помнит только браузер (`orderCountryOf`).
   */
  country?: string | null
}

export type OrderDelivery = OrderState['delivery']

const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null =>
  typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : null

/** Непустая строка без пробелов по краям, не длиннее `max`; иначе `null`. */
function line(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim()
  return s && s.length <= max ? s : null
}

/** Добавочные поля заказа — из ответа админки, с проверкой каждого значения. */
export function orderFactsOf(raw: Record<string, unknown>): OrderFacts {
  return {
    latePayment: oneOf(LATE_PAYMENTS, raw.latePayment),
    paymentUnderReview: raw.paymentUnderReview === true,
    ...('cancelReason' in raw ? { cancelReason: oneOf(CANCEL_REASONS, raw.cancelReason) } : {}),
    ...('country' in raw ? { country: paymentCountry(raw.country) ?? null } : {}),
  }
}

/**
 * Страна заказа для способов и вариантов оплаты: записанная в заказе, а её нет
 * (не записана или админка старее) — та, что помнит этот браузер (`saved`,
 * lib/orders-store). Страна из заказа важнее: письмо открыли на другом
 * устройстве, а менеджер выдавал ссылку с учётом этой страны.
 */
export function orderCountryOf(country: string | null | undefined, saved: string | null): string | null {
  return country || saved
}

/**
 * Доставка заказа. `typeLabel` — подпись админки по-русски («Курьер», «ПВЗ»):
 * запасная, витрина называет способ сама (`deliveryMethod`). Трек длиннее 64
 * знаков — не номер накладной, а что-то другое: не показываем.
 */
export function orderDeliveryOf(raw: unknown): Required<Omit<OrderDelivery, 'arranged'>> & Pick<OrderDelivery, 'arranged'> {
  const d = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
  return {
    // По договорённости (С-2 сквозной проверки) — только явное `true`.
    ...(d.arranged === true ? { arranged: true } : {}),
    type: typeof d.type === 'string' ? d.type : '',
    typeLabel: typeof d.typeLabel === 'string' ? d.typeLabel : '',
    city: line(d.city, 200),
    address: line(d.address, 500),
    pvzCode: line(d.pvzCode, 64),
    pointType: oneOf<PointType>(['PVZ', 'POSTAMAT'], d.pointType),
    track: line(d.track, 64),
  }
}

/* ─── Что с заказом ────────────────────────────────────────────────────── */

/**
 * Закрытый заказ — что сказать о нём:
 *   • `unpaid` — автоотмена: онлайн-оплата не поступила за срок;
 *   • `shop` — отменил магазин;
 *   • `plain` — отменён, причина неизвестна (или заказ без онлайн-оплаты);
 *   • `refund` / `refunded` — отменён, деньги у магазина / возвращены;
 *   • `returnRefund` / `returnRefunded` — возвращён, деньги у магазина / возвращены;
 *   • `lateRefund` / `lateRefunded` / `lateKept` — деньги пришли после отмены:
 *     вернём / вернули / учтены в новом заказе.
 */
export type ClosedKind =
  | 'unpaid'
  | 'shop'
  | 'plain'
  | 'refund'
  | 'refunded'
  | 'returnRefund'
  | 'returnRefunded'
  | 'lateRefund'
  | 'lateRefunded'
  | 'lateKept'

export type OrderSituation = { kind: 'closed'; closed: ClosedKind } | { kind: 'review' } | { kind: 'open' }

type SituationInput = Pick<OrderState, 'status' | 'paymentStatus' | 'paymentMethod'> &
  Partial<Pick<OrderState, 'latePayment' | 'paymentUnderReview' | 'cancelReason'>>

const closedStatus = (status: string) => status === 'cancelled' || status === 'refunded'

const LATE: Record<LatePayment, ClosedKind> = {
  refund_pending: 'lateRefund',
  refunded: 'lateRefunded',
  kept: 'lateKept',
}

/**
 * Заказ закрыт (и как), оплата на проверке или заказ открыт — тогда прежний
 * разбор оплаты (lib/checkout-pay, `orderPayNote`, `donePayView`).
 *
 * Признакам не верим против статуса: поздние деньги — только у закрытого
 * заказа (у открытого контракт обещает `null`), проверка — только у открытого
 * и ещё не оплаченного.
 */
export function orderSituation(order: SituationInput): OrderSituation {
  const closed = closedStatus(order.status)
  if (closed && order.latePayment && Object.hasOwn(LATE, order.latePayment)) {
    return { kind: 'closed', closed: LATE[order.latePayment] }
  }
  if (
    !closed &&
    order.paymentUnderReview === true &&
    (order.paymentStatus === 'pending' || order.paymentStatus === 'failed')
  ) {
    return { kind: 'review' }
  }
  const base = cancelKind(order)
  if (!base) return { kind: 'open' }
  if (base !== 'unpaid' && base !== 'closed') return { kind: 'closed', closed: base }
  // Денег у магазина нет — решает причина. Поля нет (админка старее 10а) —
  // как раньше: онлайн-заказ без денег — автоотмена, прочее — «отменён».
  const reason = order.cancelReason
  const kind: ClosedKind =
    reason === 'unpaid_timeout'
      ? 'unpaid'
      : reason === 'shop'
        ? 'shop'
        : reason === undefined && base === 'unpaid'
          ? 'unpaid'
          : 'plain'
  return { kind: 'closed', closed: kind }
}

/**
 * Что под текстом закрытого заказа. `contacts` — деньги у магазина или решение
 * за ним: телефон и почта. `reorder` — «Оформить заново» (позиции обратно в
 * корзину): нет, пока поздние деньги у магазина — иначе покупательница
 * заплатит второй раз, а магазин мог учесть эти деньги в новом заказе.
 * `note` — «резерв снят, можно оформить заново»: у автоотмены.
 */
export function closedOffers(kind: ClosedKind): { contacts: boolean; reorder: boolean; note: boolean } {
  return {
    contacts: kind === 'refund' || kind === 'returnRefund' || kind === 'shop' || kind === 'lateRefund' || kind === 'lateKept',
    reorder: kind !== 'lateRefund' && kind !== 'lateKept',
    note: kind === 'unpaid',
  }
}

/**
 * Ячейка «Оплата» вместо подписи админки — когда та спорит с блоком над ней:
 * «Ожидает» рядом с «деньги пришли после отмены» или «оплата на проверке».
 * `null` — подпись админки как есть.
 */
export function payCellOf(
  order: SituationInput,
  situation: OrderSituation,
): 'refundDue' | 'refunded' | 'kept' | 'review' | null {
  if (situation.kind === 'review') return 'review'
  if (situation.kind === 'closed') {
    if (situation.closed === 'lateRefund') return 'refundDue'
    if (situation.closed === 'lateRefunded') return 'refunded'
    if (situation.closed === 'lateKept') return 'kept'
  }
  return paymentCell(order)
}

/* ─── Крупный статус ───────────────────────────────────────────────────── */

/** Как далеко продвинулся заказ — для крупного статуса. */
const RANK: Readonly<Record<string, number>> = {
  new: 0,
  awaiting_payment: 0,
  paid: 1,
  packed: 2,
  shipped: 3,
  delivered: 4,
  completed: 5,
}

/**
 * Код крупного статуса заказа: самый дальний из статуса заказа, оплаты и
 * доставки. Статус заказа магазин двигает руками и может не тронуть вовсе, а
 * оплату и доставку админка двигает сама — и оплаченный, доставленный заказ
 * крупно назывался «Новый» (Н8). Оплачен — не меньше «Оплачен», посылка в
 * пути — «Отгружен», доставлена — «Доставлен». Отменённый, возвращённый и
 * незнакомый код — как есть.
 */
export function headlineStatus(order: Pick<OrderState, 'status' | 'paymentStatus' | 'deliveryStatus'>): string {
  if (!Object.hasOwn(RANK, order.status)) return order.status
  const steps: [string, number][] = [[order.status, RANK[order.status]]]
  if (order.paymentStatus === 'paid') steps.push(['paid', RANK.paid])
  if (order.deliveryStatus === 'in_transit') steps.push(['shipped', RANK.shipped])
  if (order.deliveryStatus === 'delivered') steps.push(['delivered', RANK.delivered])
  return steps.reduce((a, b) => (b[1] > a[1] ? b : a))[0]
}

/* ─── Доставка ─────────────────────────────────────────────────────────── */

/** Отслеживание посылки на сайте СДЭК — тот же адрес, что в письме «Заказ отправлен». */
export const CDEK_TRACK_URL = 'https://www.cdek.ru/ru/tracking?order_id='

/** Заказ уже ушёл к покупательнице или закрыт: «доставка ожидает» и «номер появится» с ним спорят. */
const PAST_WAITING: readonly string[] = ['shipped', 'delivered', 'completed', 'cancelled', 'refunded']

/**
 * Трек-номер на странице заказа. Есть — ссылкой на отслеживание СДЭК.
 * Нет, а накладная ещё не создана или без номера (`pending`, `registered`), и
 * заказ уже идёт к отправке (оплачен или оплата при получении/по счёту) —
 * «номер появится, когда служба доставки его присвоит», а не пустое место
 * (docs/21 §2, 10в). Не оплачен онлайн, на проверке, закрыт, самовывоз —
 * строки нет: отправлять пока нечего или некуда. Отгружен, доставлен, завершён —
 * тоже нет: ждать больше нечего, а такая строка осталась бы навсегда (ревью, мелочь 3).
 */
export function trackView(
  order: Pick<OrderState, 'status' | 'paymentStatus' | 'paymentMethod' | 'deliveryStatus' | 'delivery'> &
    Partial<Pick<OrderState, 'paymentUnderReview'>>,
): { kind: 'link'; number: string; href: string } | { kind: 'plain'; number: string } | { kind: 'soon' } | null {
  const track = order.delivery.track
  // По договорённости (С-2): везёт не СДЭК — номер без ссылки на СДЭК, а пока
  // его нет — без «номер появится»: его сообщит менеджер.
  if (order.delivery.arranged === true) return track ? { kind: 'plain', number: track } : null
  if (track) return { kind: 'link', number: track, href: `${CDEK_TRACK_URL}${encodeURIComponent(track)}` }
  if (PAST_WAITING.includes(order.status) || order.paymentUnderReview === true) return null
  if (order.delivery.type !== 'courier' && order.delivery.type !== 'pvz') return null
  if (order.deliveryStatus !== '' && order.deliveryStatus !== 'pending' && order.deliveryStatus !== 'registered') {
    return null
  }
  const online = order.paymentMethod === 'card' || order.paymentMethod === 'sbp'
  return !online || order.paymentStatus === 'paid' ? { kind: 'soon' } : null
}

/**
 * Доставка не удалась, а заказ ещё открыт: посылка возвращается (`returned`) или
 * отправка отменена (`cancelled`). Раньше в ячейке стояло «Возврат» или
 * «Отменена», и больше ни слова: что делать, покупательнице не сказано. У
 * закрытого заказа свой блок — `null`.
 */
export function deliveryTrouble(order: Pick<OrderState, 'status' | 'deliveryStatus'>): 'returned' | 'cancelled' | null {
  if (closedStatus(order.status)) return null
  return order.deliveryStatus === 'returned' || order.deliveryStatus === 'cancelled' ? order.deliveryStatus : null
}

/**
 * Текст о беде с доставкой. Отправка отменена, а заказ ещё не оплачен: рядом
 * стояли «Отправка отменена» и «Заказ ждёт оплаты» с кнопкой, и покупательница
 * платила бы за то, что сейчас никто не повезёт (ревью, мелочь 7). Поэтому
 * отдельный текст, а страница заказа прячет «Оплатить», пока беда не снята.
 */
export function deliveryTroubleText(
  order: Pick<OrderState, 'status' | 'deliveryStatus' | 'paymentStatus' | 'paymentMethod'>,
): 'deliveryReturned' | 'deliveryCancelled' | 'deliveryCancelledUnpaid' | null {
  const trouble = deliveryTrouble(order)
  if (trouble === 'returned') return 'deliveryReturned'
  if (trouble === 'cancelled') return isPayable(order) ? 'deliveryCancelledUnpaid' : 'deliveryCancelled'
  return null
}

/**
 * Показывать ли ячейку «Доставка» на странице заказа (С-4 ревью админки).
 *
 * Раньше ячейка стояла всегда, и у завершённого самовывоза покупательница
 * навсегда видела «Доставка: Ожидает»: посылки там нет, и статус доставки
 * админка у него не ведёт (lib/orders/closed-order.ts там, №38). Правило:
 *
 *   • самовывоз — ячейки нет: о выдаче говорит статус заказа;
 *   • по договорённости — накладной нет, СДЭК статус не двигает, и «Ожидает»
 *     стояло бы так же вечно: ячейка появляется, только когда менеджер сдвинул
 *     статус руками, а до того о доставке говорит блок ниже (`arrangedNote`);
 *   • курьер и пункт — «Ожидает» правда, пока заказ открыт; рядом с «Отменён»
 *     или «Завершён» её нет: никто ничего не ждёт. Другие статусы — факты
 *     («В пути», «Возврат») и видны всегда;
 *   • статуса нет вовсе — ячейка была бы пустой.
 */
export function deliveryStatusShown(order: Pick<OrderState, 'status' | 'deliveryStatus' | 'delivery'>): boolean {
  if (order.delivery.type === 'pickup' || order.deliveryStatus === '') return false
  if (order.deliveryStatus !== 'pending') return true
  return order.delivery.arranged !== true && !PAST_WAITING.includes(order.status)
}

/**
 * Текст под доставкой по договорённости. Номер есть — про номер. Заказ уже отгружен,
 * доставлен или завершён — без обещания «менеджер согласует»: ждать нечего (ревью, мелочь 3).
 */
export function arrangedNoteOf(
  order: Pick<OrderState, 'status' | 'paymentStatus' | 'deliveryStatus'> & { delivery: Pick<OrderDelivery, 'track'> },
): 'arrangedNote' | 'arrangedTrackNote' | 'arrangedDoneNote' {
  if (order.delivery.track) return 'arrangedTrackNote'
  return PAST_WAITING.includes(headlineStatus(order)) ? 'arrangedDoneNote' : 'arrangedNote'
}

/** Способ доставки словами витрины; незнакомый тип — `null` (тогда подпись админки). */
export function deliveryMethod(
  delivery: Pick<OrderDelivery, 'type'> & Partial<Pick<OrderDelivery, 'pointType' | 'arranged'>>,
): 'courier' | 'pvz' | 'postamat' | 'pickup' | 'arranged' | null {
  if (delivery.arranged === true) return 'arranged'
  switch (delivery.type) {
    case 'courier':
      return 'courier'
    case 'pvz':
      return delivery.pointType === 'POSTAMAT' ? 'postamat' : 'pvz'
    case 'pickup':
      return 'pickup'
    default:
      return null
  }
}

/* ─── «Заказ принят» ───────────────────────────────────────────────────── */

/**
 * Показывать ли на «заказ принят» обещание «Мы свяжемся с вами, чтобы
 * подтвердить состав и срок доставки» (Т4).
 *
 * Заказ ждёт онлайн-оплаты — нет: над ним «заказ ждёт оплаты» и «Оплатить»,
 * а «мы свяжемся» читалось как «платить не надо, ждите звонка» — и заказ
 * отменялся сам, не дождавшись денег. Обещание — у оплаченного, у заказа при
 * получении и «счётом» (там магазин и правда свяжется). У закрытого и
 * проверяемого заказа — свой текст, обещания нет.
 *
 * Заказ ещё не прочитан: магазин принимает оплату на месте (`online: false`)
 * — обещание сразу, как раньше; с онлайн-оплатой — только когда заказ
 * прочитан, иначе оно мелькало бы и пропадало. Ключа к заказу в этом браузере
 * нет (`hasKey: false`, Т7: банк вернул в другой браузер) — статус не
 * прочитать, и вместо обещания — «откройте заказ по ссылке из письма».
 * `hasKey: null` — ещё не знаем (сервер, первая отрисовка).
 */
export function doneLeadShown(args: {
  online: boolean
  order: (SituationInput & Pick<OrderState, 'paymentMethod'>) | null
  hasKey: boolean | null
}): boolean {
  if (args.hasKey === false) return false
  if (!args.order) return !args.online
  if (orderSituation(args.order).kind !== 'open') return false
  const o = args.order
  const awaitingOnline =
    (o.paymentMethod === 'card' || o.paymentMethod === 'sbp') && (o.paymentStatus === 'pending' || o.paymentStatus === 'failed')
  return !awaitingOnline
}

/**
 * Заголовок «заказ принят» (пачка 16). Ключа к заказу в этом браузере нет —
 * не «заказ принят»: принят ли заказ с таким номером, странице неизвестно, а
 * тестировщик открыл `/checkout/done?number=<выдуманный>` и прочёл «ЗАКАЗ
 * ПРИНЯТ». Тогда — «статус заказа здесь не виден» и путь к нему (письмо,
 * магазин). Отменён — «заказ отменён». Ключ есть или ещё не прочитан (сервер,
 * первая отрисовка) — «заказ принят», как почти всегда и есть.
 */
export function doneTitle(args: { cancelled: boolean; hasKey: boolean | null }): 'cancelled' | 'noKey' | 'accepted' {
  if (args.cancelled) return 'cancelled'
  return args.hasKey === false ? 'noKey' : 'accepted'
}
