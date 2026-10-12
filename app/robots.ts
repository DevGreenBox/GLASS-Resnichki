import type { MetadataRoute } from 'next'
import { LOCALES } from '@/lib/i18n'

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://glass.example'

/**
 * Пока домен не выбран и витрина стоит на предпросмотре, индексировать её
 * нельзя: черновик с пустыми ценами уйдёт в выдачу. Открывается одной
 * переменной окружения — NEXT_PUBLIC_INDEXABLE=1 на боевом домене.
 */
export default function robots(): MetadataRoute.Robots {
  const open = process.env.NEXT_PUBLIC_INDEXABLE === '1'
  return {
    rules: open
      ? {
          userAgent: '*',
          allow: '/',
          // Корзина, оформление и заказ у каждого свои. Отдельно важен
          // `/orders/`: по ссылке из письма заказ открывается ключом в адресе,
          // и такой ссылке в индексе не место ни в каком виде.
          disallow: LOCALES.flatMap((lang) => [
            `/${lang}/cart`,
            `/${lang}/checkout`,
            `/${lang}/orders/`,
          ]).concat('/orders/'),
        }
      : { userAgent: '*', disallow: '/' },
    sitemap: `${SITE}/sitemap.xml`,
  }
}
