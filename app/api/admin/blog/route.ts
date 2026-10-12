/**
 * Чтение и запись записей блога из встроенной админки.
 *
 * Обе ручки за одной проверкой сессии. Чтение закрыто наравне с записью не
 * из-за секретности текстов, а потому что черновик — это ещё не публикация:
 * то, что лежит в файле, может быть не готово к показу.
 */

import { isAuthed } from '@/lib/admin-auth'
import { getPosts, savePosts } from '@/lib/blog'

export async function GET() {
  if (!(await isAuthed())) return Response.json({ error: 'unauthorized' }, { status: 401 })
  return Response.json({ posts: await getPosts() })
}

export async function POST(request: Request) {
  if (!(await isAuthed())) return Response.json({ error: 'unauthorized' }, { status: 401 })

  let body: { posts?: unknown }
  try {
    body = (await request.json()) as { posts?: unknown }
  } catch {
    return Response.json({ error: 'bad-request' }, { status: 400 })
  }

  // Приведение и обрезка — внутри savePosts: на диск не попадает ничего,
  // чего не прошло бы через нормализацию.
  const posts = await savePosts(body.posts)
  return Response.json({ ok: true, posts })
}
