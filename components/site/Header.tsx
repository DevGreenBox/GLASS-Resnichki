'use client'

import Link from 'next/link'
import Image from 'next/image'
import { useState } from 'react'
import { CONTENT } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import { Switchers } from '@/components/site/Switchers'
import { PromoBar } from '@/components/site/PromoBar'
import { CartCount } from '@/components/site/CartCount'
import { FavCount } from '@/components/site/FavCount'
import { IconAccount, IconBag, IconHeart } from '@/components/site/Icon'
import { SearchPanel } from '@/components/site/SearchPanel'
import { COLLECTION_SLUGS, pickBySlugs } from '@/lib/catalog'
import { useCatalog } from '@/components/CatalogProvider'
import { EVENTS_UI } from '@/lib/events'
import { CHOSEN_UI } from '@/lib/chosen'
import { COLLAB_UI } from '@/lib/collab'

/**
 * Шапка. Клиентская, потому что показывает счётчик корзины и открывает меню.
 *
 * Мобильное решение отдельное: на 390 навигация уезжает в полноэкранную панель,
 * а в шапке остаются только логотип, поиск и корзина — три цели, в которые
 * попадают большим пальцем.
 *
 * ЛОГОТИП НЕ СЖИМАЕТСЯ НИКОГДА (пачка 16). Строка меню набрана без переносов,
 * и когда пунктов было больше, чем места, flex отдавал недостающее логотипу:
 * на 1920 при масштабе Windows 125 % (окно 1536 CSS px) от «S GLASS»
 * оставалось «S |||» (замечание тестировщика 15.11). Теперь логотип
 * `shrink-0`, а наборы пунктов включаются по ширине, замеренной на самом
 * длинном языке — русском — с запасом на полосу прокрутки Windows (17 px) и
 * разницу в отрисовке шрифта (замер 16.11, gate/16-store/pw/header-need.mjs):
 *
 *   < 1120 — компактный вид: «Меню», логотип, знаки (на 1024 русская строка
 *            из четырёх пунктов не помещалась на 24 px);
 *   1120+  — каталог, блог, «нас выбирают», «помощь» плашкой;
 *   1472+  — вместо «помощи» доставка, возврат и контакты строкой (нужно 1419);
 *   1760+  — ещё «сотрудничество» и «о бренде» (нужно 1696).
 */
export function Header({ lang }: { lang: Locale }) {
  const t = CONTENT[lang]
  const { products } = useCatalog()
  const [open, setOpen] = useState(false)

  const links = [
    { href: `/${lang}/catalog`, label: t.nav.shop },
    { href: `/${lang}/catalog?category=lashes`, label: t.nav.lashes },
    { href: `/${lang}/catalog?category=care`, label: t.nav.care },
    { href: `/${lang}/catalog?category=tools`, label: t.nav.tools },
    { href: `/${lang}/info/about`, label: t.nav.about },
  ]

  /**
   * Служебные страницы. До этого они жили только в футере, и вопрос «когда
   * приедет и как вернуть» заставлял прокрутить всю страницу до конца — а
   * задают его чаще всего до покупки, а не после. Тот же список, та же панель,
   * что у каталога: в шапке он стоит рядом с решением, которое от него
   * зависит.
   */
  const care = [
    { href: `/${lang}/info/delivery`, label: t.footer.delivery },
    { href: `/${lang}/info/returns`, label: t.footer.returns },
    { href: `/${lang}/info/contacts`, label: t.footer.contacts },
    { href: `/${lang}/info/privacy`, label: t.footer.privacy },
  ]

  /**
   * Коллекции в выпадающей панели.
   *
   * Плоский ряд из пяти ссылок был нормален для пятнадцати позиций. Сейчас
   * позиций больше двадцати, и коллекционные линейки не видно ниоткуда, кроме
   * блока на главной. Панель раскрывается наведением и, что важнее,
   * получением фокуса с клавиатуры — состояния в JS нет вовсе, поэтому нечему
   * рассинхронизироваться и не нужно ловить нажатие мимо панели.
   *
   * На телефоне панели нет: там всё меню и так развёрнуто списком.
   *
   * Ни одной коллекционной линейки в каталоге админки — колонки нет вовсе,
   * панель остаётся с одними категориями: подпись «Коллекции» над пустым
   * списком читалась как поломка (аудит E-03).
   */
  const collections = pickBySlugs(products, COLLECTION_SLUGS)

  return (
    <>
      {/*
        Первая остановка Tab на любой странице. Без неё клавиатура и экранный
        диктор проходят шапку целиком — логотип, шесть пунктов меню, поиск,
        кабинет, избранное и корзину, — прежде чем добраться до текста, и так
        на каждой странице подряд.

        Видна только в фокусе: скрыта тем же `sr-only`, что и подписи полей,
        а на фокусе возвращается в поток и встаёт поверх липкой шапки.
      */}
      <a href="#main" className="skip-link">
        {t.nav.skip}
      </a>
      <PromoBar lang={lang} />
      <header className="sticky top-0 z-50 border-b border-[var(--color-rule)] bg-[var(--color-paper)]">
      {/* На экране меньше 390 px промежутки строки вдвое меньше, а меньше 360 px
          слово логотипа прячется, как при открытом меню (проверка регрессий
          пачки 16): логотип больше не сжимается, и на 320 корзина уезжала за
          край экрана, на 360 при 10+ штуках в корзине обрезался счётчик, а на
          375 значки заезжали в правое поле. */}
      <div className="wrap flex h-[var(--header-h)] items-center gap-4 max-[390px]:gap-2">
        <button
          type="button"
          className="t-nav tap -ms-2 px-2 min-[1120px]:hidden"
          aria-expanded={open}
          aria-controls="mobile-nav"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? t.nav.close : t.nav.menu}
        </button>

        {/* Логотип разложен на знак и надпись: вертикальный локап целиком
            в полосе высотой 72px нечитаем — слово GLASS сжималось бы до 8px. */}
        <Link href={`/${lang}`} className="tap shrink-0 gap-3" aria-label="GLASS OWM">
          <Image src="/media/logo-mark.png" alt="" width={210} height={254} priority className="h-9 w-auto" />
          {/* Пока меню открыто, слово прячется, а знак остаётся: «Закрыть»
              шире «Меню» на тридцать пикселей, и на 390 логотип наезжал на
              корзину. Марка при этом никуда не девается. */}
          <Image
            src="/media/logo-word.png"
            alt=""
            width={770}
            height={116}
            priority
            className={`h-4 w-auto max-[360px]:hidden ${open ? 'hidden min-[1120px]:block' : ''}`}
          />
        </Link>

        <nav aria-label={t.nav.menu} className="t-nav ms-6 hidden items-center gap-5 whitespace-nowrap min-[1120px]:flex xl:ms-8">
          <div className="group/nav relative">
            <Link href={`/${lang}/catalog`} className="lnk tap">
              {t.nav.shop}
            </Link>

            <div className="invisible absolute start-0 top-full z-10 -translate-y-1 opacity-0 transition-[opacity,translate,visibility] duration-[var(--dur)] ease-[var(--ease-brand)] group-focus-within/nav:visible group-focus-within/nav:translate-y-0 group-focus-within/nav:opacity-100 group-hover/nav:visible group-hover/nav:translate-y-0 group-hover/nav:opacity-100">
              <div
                className={`mt-px grid w-max gap-x-14 gap-y-3 border border-[var(--color-rule)] bg-[var(--color-paper)] p-7 ${
                  collections.length ? 'grid-cols-2' : 'grid-cols-1'
                }`}
              >
                <p className="t-label t-muted">{t.catalog.category}</p>
                {collections.length ? <p className="t-label t-muted">{t.blocks.collectionsTitle}</p> : null}

                <ul className="flex flex-col gap-1">
                  {links.slice(1).map((l) => (
                    <li key={l.href}>
                      <Link href={l.href} className="lnk tap-sm block py-1">
                        {l.label}
                      </Link>
                    </li>
                  ))}
                  {/* Рядом с «О бренде»: в строке «Сотрудничество» только с 1760,
                      а ниже до него из шапки было не добраться (проверка
                      регрессий пачки 16: с 1536 до 1760 его не стало и в строке). */}
                  <li>
                    <Link href={`/${lang}/collab`} className="lnk tap-sm block py-1">
                      {COLLAB_UI[lang].nav}
                    </Link>
                  </li>
                </ul>

                {collections.length ? (
                  <ul className="flex flex-col gap-1">
                    {collections.map((p) => (
                      <li key={p.id}>
                        <Link href={`/${lang}/product/${p.slug}`} className="lnk tap-sm block py-1">
                          {p.slug.replace(/-/g, ' ').toUpperCase()}
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </div>
          </div>

          {/* Блог и «нас выбирают» стоят в строке всегда, в отличие от
              «о бренде». Это два разных вопроса перед покупкой — «живой ли
              бренд» и «кто его уже проверил», — и оба задают до каталога, а
              не после. Спрятать их за наведением значило бы, что их не
              найдут: до этого ни того, ни другого не было видно ниоткуда. */}
          <Link href={`/${lang}/events`} className="lnk tap">
            {EVENTS_UI[lang].nav}
          </Link>
          <Link href={`/${lang}/chosen`} className="lnk tap">
            {CHOSEN_UI[lang].nav}
          </Link>

          {/* Разделы каталога живут в плашке слева и в строке не повторяются:
              вместе с «О бренде» они занимали 400 px, а на 1024 их вовсе не
              было куда поставить. «О бренде» возвращается в строку с 1760,
              где место есть и в русской строке (с 1536 его не было — пачка 16);
              ниже он там же, в плашке.

              «Сотрудничество» — там же и по той же причине: оно адресовано
              мастерам и салонам, а не покупателю, и в тесной строке уступает
              место блогу. В плашке оно стоит последним пунктом, полный список
              — ещё и в футере. */}
          <Link href={`/${lang}/collab`} className="lnk tap hidden min-[1760px]:inline-flex">
            {COLLAB_UI[lang].nav}
          </Link>
          <Link href={`/${lang}/info/about`} className="lnk tap hidden min-[1760px]:inline-flex">
            {t.nav.about}
          </Link>

          {/* Служебные разделы стоят в строке ссылками, а не за словом
              «Помощь»: вопрос «когда приедет и как вернуть» задают до покупки,
              и лишнее наведение на пути к ответу здесь ни к чему.

              Три из четырёх: «Конфиденциальность» набором шапки требует
              207 px — с ней строка перестаёт помещаться даже на 1536. Это
              юридическая страница, её место в футере, где она и осталась.

              Ниже 1472 в русской строке нет места и на три (пачка 16: с 1280
              они сжимали логотип), поэтому там они сворачиваются в ту же
              плашку, что была раньше. */}
          {care.slice(0, 3).map((l) => (
            <Link key={l.href} href={l.href} className="lnk tap hidden min-[1472px]:inline-flex">
              {l.label}
            </Link>
          ))}

          <div className="group/care relative min-[1472px]:hidden">
            <Link href={`/${lang}/info/delivery`} className="lnk tap">
              {t.footer.care}
            </Link>

            <div className="invisible absolute start-0 top-full z-10 -translate-y-1 opacity-0 transition-[opacity,translate,visibility] duration-[var(--dur)] ease-[var(--ease-brand)] group-focus-within/care:visible group-focus-within/care:translate-y-0 group-focus-within/care:opacity-100 group-hover/care:visible group-hover/care:translate-y-0 group-hover/care:opacity-100">
              <ul className="mt-px flex w-max flex-col gap-1 border border-[var(--color-rule)] bg-[var(--color-paper)] p-7">
                {care.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} className="lnk tap-sm block py-1">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </nav>

        {/* Правый угол — знаками. Словами он стоил 250 px, и из-за них
            избранное пряталось до 640, а язык с валютой — до 1280. Знаки
            возвращают на место и то и другое, а слова остаются в мобильном
            меню, где на них есть место. */}
        <div className="t-nav ms-auto flex items-center gap-1 sm:gap-2">
          <div className="hidden min-[1120px]:block">
            <Switchers lang={lang} compact fields={['lang', 'currency']} />
          </div>
          {/* Настоящий поиск по сайту вместо ссылки на каталог. На телефоне
              его в шапке нет: он стоит первой строкой в самом меню. */}
          <span className="hidden sm:inline-flex">
            <SearchPanel lang={lang} />
          </span>

          {/* «Мои заказы» — заказы этого браузера; на телефоне — в меню.
              Панели входа больше нет: кабинета у магазина нет, а прежняя
              «входила» с любым паролем (аудит E-04). */}
          <span className="hidden sm:inline-flex">
            <Link href={`/${lang}/account`} className="lnk tap tap-icon whitespace-nowrap">
              <IconAccount />
              <span className="sr-only">{t.nav.account}</span>
            </Link>
          </span>

          {/* Сердце на карточке складывало товар в хранилище с самого начала,
              но открыть отложенное было негде. Вход стоит рядом с корзиной:
              это два одинаковых по смыслу списка, и ищут их в одном месте. */}
          <Link href={`/${lang}/favorites`} className="lnk tap tap-icon whitespace-nowrap">
            <IconHeart />
            <span className="sr-only">{t.nav.favorites}</span>
            <FavCount />
          </Link>

          <Link href={`/${lang}/cart`} className="lnk tap tap-icon whitespace-nowrap">
            <IconBag />
            <span className="sr-only">{t.nav.cart}</span>
            <span className="ms-1">
              <CartCount />
            </span>
          </Link>
        </div>
      </div>

      {open ? (
        <nav id="mobile-nav" className="wrap border-t border-[var(--color-rule)] py-4 min-[1120px]:hidden">
          <div className="border-b border-[var(--color-rule)] pb-3">
            <SearchPanel lang={lang} label />
          </div>
          <ul className="t-h3 flex flex-col">
            {links.map((l) => (
              <li key={l.href} className="border-b border-[var(--color-rule)]">
                <Link href={l.href} className="block py-4" onClick={() => setOpen(false)}>
                  {l.label}
                </Link>
              </li>
            ))}
            {/* В конце основного списка, а не в служебном ниже: на телефоне
                места хватает всем трём, и прятать их в мелкий кегль справки
                незачем — это разделы витрины, а не условия доставки. */}
            <li className="border-b border-[var(--color-rule)]">
              <Link href={`/${lang}/events`} className="block py-4" onClick={() => setOpen(false)}>
                {EVENTS_UI[lang].nav}
              </Link>
            </li>
            <li className="border-b border-[var(--color-rule)]">
              <Link href={`/${lang}/chosen`} className="block py-4" onClick={() => setOpen(false)}>
                {CHOSEN_UI[lang].nav}
              </Link>
            </li>
            <li className="border-b border-[var(--color-rule)]">
              <Link href={`/${lang}/collab`} className="block py-4" onClick={() => setOpen(false)}>
                {COLLAB_UI[lang].nav}
              </Link>
            </li>
          </ul>
          {/* На телефоне панели нет — служебные ссылки идут списком сразу
              под основными, мелким кеглем: это не витрина, а справка. */}
          <ul className="t-nav pt-4">
            {care.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="lnk tap block py-2" onClick={() => setOpen(false)}>
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>

          <div className="t-nav flex items-center gap-6 border-y border-[var(--color-rule)] py-4">
            <Link href={`/${lang}/account`} className="lnk tap" onClick={() => setOpen(false)}>
              {t.nav.account}
            </Link>
            <Link
              href={`/${lang}/favorites`}
              className="lnk tap"
              onClick={() => setOpen(false)}
            >
              {t.nav.favorites}
              <FavCount />
            </Link>
          </div>
          <div className="pt-6">
            <Switchers lang={lang} fields={['lang', 'currency']} />
          </div>
        </nav>
      ) : null}
      </header>
    </>
  )
}

