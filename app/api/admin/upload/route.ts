/**
 * Загрузка кадров блога.
 *
 * Имя файла витрина придумывает сама — 16 случайных байт плюс расширение. Имя
 * из браузера не используется вообще: это единственный способ закрыть разом
 * и выход за каталог (`../../etc/passwd`), и подмену расширения, и совпадение
 * имён у двух загрузок подряд. В ответ уходит готовый адрес отдачи, так что
 * имя клиенту и не нужно.
 *
 * Тип определяется по первым байтам, а не по `Content-Type` и не по
 * расширению: и то и другое присылает браузер, и то и другое подделывается.
 * Скрипт, названный `photo.jpg`, до диска не доходит.
 */

import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { isAuthed } from '@/lib/admin-auth'
import { UPLOAD_DIR } from '@/lib/blog'

/** 8 МБ. Съёмка с телефона укладывается, а память сервера остаётся целой. */
const MAX_BYTES = 8 * 1024 * 1024

/** Подпись файла → расширение. Ничего, кроме этих трёх, витрина не отдаёт. */
function imageKind(buf: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg'
  if (buf.length > 8 && buf.toString('hex', 0, 8) === '89504e470d0a1a0a') return 'png'
  if (
    buf.length > 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp'
  }
  return null
}

export async function POST(request: Request) {
  if (!(await isAuthed())) return Response.json({ error: 'unauthorized' }, { status: 401 })

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return Response.json({ error: 'bad-request' }, { status: 400 })
  }

  const file = form.get('file')
  if (!(file instanceof File)) return Response.json({ error: 'no-file' }, { status: 400 })
  if (file.size > MAX_BYTES) return Response.json({ error: 'too-large' }, { status: 413 })

  const bytes = Buffer.from(await file.arrayBuffer())
  const kind = imageKind(bytes)
  if (!kind) return Response.json({ error: 'not-an-image' }, { status: 415 })

  const name = `${randomBytes(16).toString('hex')}.${kind}`
  await fs.promises.mkdir(UPLOAD_DIR, { recursive: true })
  await fs.promises.writeFile(path.join(UPLOAD_DIR, name), bytes)

  return Response.json({ ok: true, url: `/api/blog/media/${name}` })
}
