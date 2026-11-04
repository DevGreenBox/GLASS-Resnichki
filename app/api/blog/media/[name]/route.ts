/**
 * Отдача кадров блога из `BLOG_DATA_DIR/uploads`.
 *
 * Каталог данных лежит вне `public` — он должен переживать выкатку, а
 * `public` уезжает вместе со сборкой, — поэтому статикой Next его не отдать
 * и нужна своя ручка.
 *
 * Кадры туда загружала встроенная админка витрины (`/api/admin/upload`,
 * удалена 04.11.2026, аудит E-15); новых не появляется, но на старые ссылаются
 * записи запасного файла блога (lib/blog, `getPosts`), поэтому отдача
 * остаётся.
 *
 * Имя проверяется шаблоном до любого обращения к диску, и шаблон описывает
 * ровно то, что выдавала загрузка: 32 шестнадцатеричных знака и одно из трёх
 * расширений. Из такого имени невозможно собрать путь наружу: ни точек
 * подряд, ни слэшей, ни `%2e` после декодирования. Поэтому `path.join` здесь
 * безопасен, а не опасен.
 *
 * Открыто без сессии намеренно: кадры стоят в опубликованных записях блога,
 * их смотрят посетители. Угадать имя нельзя — это 128 бит случайности.
 */

import fs from 'node:fs'
import path from 'node:path'
import { UPLOAD_DIR } from '@/lib/blog'

const NAME = /^[a-f0-9]{32}\.(jpg|png|webp)$/
const TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params
  if (!NAME.test(name)) return new Response('Not found', { status: 404 })

  try {
    const bytes = await fs.promises.readFile(path.join(UPLOAD_DIR, name))
    const ext = name.split('.').pop() as string
    return new Response(new Uint8Array(bytes), {
      headers: {
        'content-type': TYPES[ext],
        // Имя файла случайное и никогда не переиспользуется, поэтому содержимое
        // по адресу не меняется и сутки кэша ничего не состарят.
        'cache-control': 'public, max-age=86400',
      },
    })
  } catch {
    // Отсутствие файла и запрет на чтение — для посетителя одно и то же:
    // существование файла подсказкой наружу не выдаём.
    return new Response('Not found', { status: 404 })
  }
}
