/**
 * Соцсети магазина из настроек админки («Реквизиты и контакты → Соцсети»,
 * `contacts.socials` в `GET /settings`, docs/21 §6): Instagram, WhatsApp,
 * Telegram и ВКонтакте (пачка 16).
 *
 * Стоят в подвале каждой страницы (`socialList`) и там, где покупательнице
 * нужен живой человек, а почты и телефона мало: «Нет в наличии» — «Написать
 * менеджеру» (Т6), заказ через менеджера в страну без онлайн-оплаты (Т8; ОАЭ,
 * Турция, «другая страна» — там пишут в мессенджер, а не на почту),
 * «отменён магазином», «деньги вернём», возврат.
 *
 * Тип соцсети в админке — свободный текст («Instagram», «инста», «Ватсап»),
 * поэтому площадку узнаём по адресу, а не по подписи. Адрес — только http(s)
 * на хосте площадки: строка из админки идёт в `href`, и `javascript:` или
 * чужой хост с похожим именем в разметку не попадают. Ссылка без аккаунта
 * (голый `https://instagram.com`, `wa.me/` без номера) — не ссылка на магазин:
 * её нет на сайте. Список площадок и адресов — договор с подсказкой в админке
 * (пачка 16): instagram.com, wa.me и api.whatsapp.com, t.me, vk.com и vk.ru.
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

/** Один сегмент пути без завершающей косой черты: `/glass/` → `glass`; вложенный путь — `null`. */
function onlySegment(url: URL): string | null {
  const parts = url.pathname.split('/').filter(Boolean)
  if (parts.length !== 1) return null
  try {
    return decodeURIComponent(parts[0])
  } catch {
    // Битая %-последовательность — не имя аккаунта.
    return null
  }
}

/** Ник Instagram — правило самой площадки (как у «Сотрудничества», lib/collab). */
const HANDLE = /^[A-Za-z0-9._]{1,30}$/

/** Instagram с ником: `instagram.com/<ник>`. Без ника (главная, пост) — `null`. */
export function instagramLink(raw: string): SocialLink | null {
  const url = parse(raw)
  if (!url || (host(url) !== 'instagram.com' && host(url) !== 'instagr.am')) return null
  const handle = onlySegment(url)
  return handle && HANDLE.test(handle) ? { href: url.href, label: `@${handle}` } : null
}

/** Номер в международном виде без «+»: 7–15 цифр. */
const PHONE = /^\d{7,15}$/

/**
 * WhatsApp с номером: `wa.me/79655092049` и
 * `api.whatsapp.com/send?phone=79655092049`. Без номера, ссылка на группу или
 * канал — `null`: подсказка в админке называет только эти два адреса.
 */
export function whatsappLink(raw: string): SocialLink | null {
  const url = parse(raw)
  if (!url) return null
  const asked =
    host(url) === 'wa.me'
      ? onlySegment(url)
      : host(url) === 'api.whatsapp.com'
        ? url.searchParams.get('phone')
        : null
  // «+» перед номером: в параметре адреса он читается как пробел (`?phone=+7…`).
  const digits = asked?.trim().replace(/^\+/, '')
  return digits && PHONE.test(digits) ? { href: url.href, label: `+${digits}` } : null
}

/** Имя в Telegram — правило площадки: 5–32 знака, латиница, цифры и «_», начинается с буквы. */
const TG_NAME = /^[A-Za-z][A-Za-z0-9_]{4,31}$/

/** Telegram: `t.me/<имя>` или `t.me/+<номер>`. Приглашение, превью канала — `null`. */
export function telegramLink(raw: string): SocialLink | null {
  const url = parse(raw)
  if (!url || host(url) !== 't.me') return null
  const name = onlySegment(url)
  if (!name) return null
  if (TG_NAME.test(name)) return { href: url.href, label: `@${name}` }
  return name.startsWith('+') && PHONE.test(name.slice(1)) ? { href: url.href, label: name } : null
}

/** Короткое имя ВКонтакте: латиница, цифры, «_» и «.» (id123, club123, glass.owm). */
const VK_NAME = /^[A-Za-z0-9_.]{2,32}$/
const VK_HOSTS = new Set(['vk.com', 'vk.ru', 'm.vk.com', 'm.vk.ru'])

/** ВКонтакте: `vk.com/<имя>` или `vk.ru/<имя>`; подпись — адрес без протокола. */
export function vkLink(raw: string): SocialLink | null {
  const url = parse(raw)
  if (!url || !VK_HOSTS.has(host(url))) return null
  const name = onlySegment(url)
  return name && VK_NAME.test(name) ? { href: url.href, label: `${host(url).replace(/^m\./, '')}/${name}` } : null
}

export type SocialLinks = {
  instagram: SocialLink | null
  whatsapp: SocialLink | null
  telegram: SocialLink | null
  vk: SocialLink | null
}

/**
 * Первая ссылка каждой площадки из списка соцсетей админки; нет или не
 * ссылка на аккаунт — `null`.
 */
export function socialLinks(raw: unknown): SocialLinks {
  const out: SocialLinks = { instagram: null, whatsapp: null, telegram: null, vk: null }
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const url = typeof item === 'object' && item !== null ? (item as { url?: unknown }).url : undefined
      if (typeof url !== 'string') continue
      out.instagram ??= instagramLink(url)
      out.whatsapp ??= whatsappLink(url)
      out.telegram ??= telegramLink(url)
      out.vk ??= vkLink(url)
    }
  }
  return out
}

export type SocialKind = keyof SocialLinks

/** Названия площадок не переводятся: так их и ищут. */
const SOCIAL_NAME: Record<SocialKind, string> = {
  instagram: 'Instagram',
  whatsapp: 'WhatsApp',
  telegram: 'Telegram',
  vk: 'VK',
}

/** Порядок в подвале постоянный — от самой частой площадки к редкой. */
const SOCIAL_ORDER: readonly SocialKind[] = ['instagram', 'whatsapp', 'telegram', 'vk']

/** Соцсети для подвала: те, что есть, по порядку, с названием площадки. */
export function socialList(links: SocialLinks): (SocialLink & { kind: SocialKind; name: string })[] {
  return SOCIAL_ORDER.flatMap((kind) => {
    const link = links[kind]
    return link ? [{ ...link, kind, name: SOCIAL_NAME[kind] }] : []
  })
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
