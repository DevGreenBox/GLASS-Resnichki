/**
 * Instagram и WhatsApp магазина — из настроек админки («Реквизиты и
 * контакты → Соцсети», `contacts.socials` в `GET /settings`, docs/21 §6).
 *
 * Нужны там, где покупательнице нужен живой человек, а почты и телефона мало:
 * «Нет в наличии» — «Написать менеджеру» (Т6), заказ через менеджера в страну
 * без онлайн-оплаты (Т8; ОАЭ, Турция, «другая страна» — там пишут в
 * мессенджер, а не на почту), «отменён магазином», «деньги вернём».
 *
 * Тип соцсети в админке — свободный текст («Instagram», «инста», «Ватсап»),
 * поэтому площадку узнаём по адресу, а не по подписи. Адрес — только http(s)
 * на хосте площадки: строка из админки идёт в `href`, и `javascript:` или
 * чужой хост с похожим именем в разметку не попадают.
 *
 * Модуль без сети: его читают и сервер (lib/admik-seller), и браузер.
 */

export type SocialLink = { href: string; label: string }

function parse(raw: string): URL | null {
  try {
    const url = new URL(raw)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
  } catch {
    return null
  }
}

const host = (url: URL) => url.hostname.toLowerCase().replace(/^www\./, '')

/** Ник Instagram — правило самой площадки (как у «Сотрудничества», lib/collab). */
const HANDLE = /^[A-Za-z0-9._]{1,30}$/

export function instagramLink(raw: string): SocialLink | null {
  const url = parse(raw)
  if (!url || (host(url) !== 'instagram.com' && host(url) !== 'instagr.am')) return null
  const parts = url.pathname.split('/').filter(Boolean)
  const handle = parts.length === 1 && HANDLE.test(parts[0]) ? parts[0] : null
  return { href: url.href, label: handle ? `@${handle}` : 'Instagram' }
}

const WA_HOSTS = new Set(['wa.me', 'api.whatsapp.com', 'whatsapp.com', 'chat.whatsapp.com'])

export function whatsappLink(raw: string): SocialLink | null {
  const url = parse(raw)
  if (!url || !WA_HOSTS.has(host(url))) return null
  // wa.me/79655092049 и api.whatsapp.com/send?phone=79655092049 — номер.
  const digits =
    host(url) === 'wa.me'
      ? url.pathname.replace(/^\//, '').replace(/\/$/, '')
      : (url.searchParams.get('phone') ?? '')
  return { href: url.href, label: /^\d{7,15}$/.test(digits) ? `+${digits}` : 'WhatsApp' }
}

/**
 * Первая ссылка на Instagram и первая на WhatsApp из списка соцсетей
 * админки; нет или не ссылка — `null`.
 */
export function socialLinks(raw: unknown): { instagram: SocialLink | null; whatsapp: SocialLink | null } {
  let instagram: SocialLink | null = null
  let whatsapp: SocialLink | null = null
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const url = typeof item === 'object' && item !== null ? (item as { url?: unknown }).url : undefined
      if (typeof url !== 'string') continue
      instagram ??= instagramLink(url)
      whatsapp ??= whatsappLink(url)
    }
  }
  return { instagram, whatsapp }
}

/**
 * Ссылка WhatsApp с готовым текстом сообщения («Нет в наличии: …»): у `wa.me`
 * и `api.whatsapp.com` — параметр `text`. Ссылка на группу и прочее — как есть.
 */
export function withMessage(href: string, text: string): string {
  const url = parse(href)
  if (!url || (host(url) !== 'wa.me' && host(url) !== 'api.whatsapp.com')) return href
  // Пробел — %20, а не «+»: так текст просят кодировать сами wa.me-ссылки.
  url.searchParams.delete('text')
  const rest = url.searchParams.toString()
  return `${url.origin}${url.pathname}?${rest ? `${rest}&` : ''}text=${encodeURIComponent(text)}`
}
