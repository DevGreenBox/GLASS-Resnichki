'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { LOCALES } from '@/lib/i18n'
import type { BlogPost } from '@/lib/blog'

/**
 * Редактор блога.
 *
 * Правка идёт целиком в памяти, а «Сохранить» отправляет весь список одним
 * запросом. Для трёх-четырёх записей это проще и надёжнее, чем ручка на
 * каждое поле: нет полусохранённого состояния, когда заголовок уехал, а
 * абзац нет, и нет гонки между двумя соседними правками.
 *
 * Запись — это заголовок и абзацы, у каждого абзаца свой текст и свои кадры.
 * Такая вложенность нужна потому, что рассказ о съёмке идёт чередованием:
 * пара строк, несколько кадров, ещё пара строк. Один общий текст и одна общая
 * галерея этого не дают.
 *
 * Все три языка стоят рядом в одной строке полей. Переключатель языка прятал
 * бы незаполненные переводы, и запись уезжала на сайт с пустым арабским —
 * заметить это можно было только на самой витрине.
 */

/** Подписи колонок языков: `ru` в полях, `RU` над ними. */
const LANG_TABS = LOCALES.map((l) => [l, l.toUpperCase()] as const)

/**
 * Выбор файлов спрятан за обычной кнопкой: системный `input[type=file]`
 * рисуется браузером и выбивается из набора витрины. Значение сбрасывается
 * сразу после чтения — иначе повторный выбор того же файла не даёт события
 * `change`, и кадр второй раз не добавить.
 */
function PhotoPicker({ onFiles }: { onFiles: (files: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="grid w-28 place-items-center">
      <button
        type="button"
        onClick={() => input.current?.click()}
        className="tile grid aspect-square w-full place-items-center border border-dashed border-[var(--color-rule)] text-[var(--color-muted)]"
        style={{ background: 'transparent' }}
      >
        + Фото
      </button>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        className="sr-only"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (files.length) onFiles(files)
        }}
      />
    </div>
  )
}

export function BlogAdmin({ initialPosts }: { initialPosts: BlogPost[] }) {
  const router = useRouter()
  const [posts, setPosts] = useState<BlogPost[]>(initialPosts)
  const [saving, setSaving] = useState(false)
  const [note, setNote] = useState('')

  /**
   * Правка через копию: `structuredClone` даёт новое дерево целиком, и
   * вложенные `posts[i].blocks[j].photos` не приходится пересобирать руками
   * на каждом уровне. Записей единицы, цена копии незаметна, а мутация
   * исходного состояния в React не перерисовала бы ничего.
   */
  const edit = (fn: (draft: BlogPost[]) => void) => {
    setPosts((prev) => {
      const draft = structuredClone(prev)
      fn(draft)
      return draft
    })
    setNote('')
  }

  /** Перестановка на месте. Выход за границы списка просто ничего не делает. */
  const move = <T,>(list: T[], from: number, delta: number) => {
    const to = from + delta
    if (to < 0 || to >= list.length) return
    ;[list[from], list[to]] = [list[to], list[from]]
  }

  const upload = async (file: File): Promise<string | null> => {
    const body = new FormData()
    body.append('file', file)
    const res = await fetch('/api/admin/upload', { method: 'POST', body })
    if (!res.ok) return null
    return ((await res.json()) as { url?: string }).url ?? null
  }

  const save = async () => {
    setSaving(true)
    setNote('')
    try {
      const res = await fetch('/api/admin/blog', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ posts }),
      })
      if (res.ok) {
        setNote('Сохранено.')
        // Перезапрос страницы: сервер приводит и обрезает записи при записи
        // на диск, и редактор должен показывать то, что легло, а не то, что
        // набрали.
        router.refresh()
      } else setNote('Не удалось сохранить.')
    } catch {
      setNote('Не удалось сохранить.')
    } finally {
      setSaving(false)
    }
  }

  const logout = async () => {
    await fetch('/api/admin/logout', { method: 'POST' })
    router.refresh()
  }

  return (
    <div className="wrap py-10">
      {/* Полоса действий липкая: записей бывает десяток, и «Сохранить» не
          должно уезжать за край экрана вместе с началом страницы. */}
      <div className="sticky top-0 z-10 -mx-[var(--gutter)] flex flex-wrap items-center gap-4 border-b border-[var(--color-rule)] bg-[var(--color-paper)] px-[var(--gutter)] py-3">
        <h1 className="t-h3">Блог — редактор</h1>
        <button type="button" className="btn ms-auto" onClick={save} disabled={saving}>
          {saving ? 'Сохранение…' : 'Сохранить'}
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() =>
            // В начало списка, а не в конец: блог читают сверху вниз от
            // свежего, и новая запись почти всегда самая свежая.
            edit((draft) =>
              draft.unshift({
                id: `post-${Date.now().toString(36)}`,
                date: '',
                title: { ru: '', en: '', ar: '' },
                blocks: [{ text: { ru: '', en: '', ar: '' }, photos: [] }],
              }),
            )
          }
        >
          + Пост
        </button>
        <button type="button" className="lnk tap t-nav" onClick={logout}>
          Выйти
        </button>
        {note ? <span className="t-label t-muted w-full">{note}</span> : null}
      </div>

      {posts.length === 0 ? (
        <p className="t-body t-muted mt-10">Постов нет. «+ Пост» добавит первый.</p>
      ) : null}

      <ol className="mt-8 flex flex-col gap-10">
        {posts.map((post, pi) => (
          <li key={post.id} className="border border-[var(--color-rule)] p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-3">
              <span className="t-label t-muted">Пост {pi + 1}</span>
              <input
                type="date"
                value={post.date}
                onChange={(e) => edit((draft) => void (draft[pi].date = e.target.value))}
                aria-label="Дата"
                className="inp t-nav !mt-0 w-auto"
              />
              <span className="ms-auto flex gap-2">
                <button
                  type="button"
                  className="lnk tap t-label"
                  onClick={() => edit((draft) => move(draft, pi, -1))}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="lnk tap t-label"
                  onClick={() => edit((draft) => move(draft, pi, 1))}
                >
                  ↓
                </button>
                <button
                  type="button"
                  className="lnk tap t-label"
                  onClick={() => edit((draft) => void draft.splice(pi, 1))}
                >
                  Удалить пост
                </button>
              </span>
            </div>

            <p className="t-label t-muted mt-5">Заголовок</p>
            <div className="mt-1 grid gap-2 sm:grid-cols-3">
              {LANG_TABS.map(([code, label]) => (
                <label key={code} className="block">
                  <span className="t-label t-muted">{label}</span>
                  <input
                    value={post.title[code]}
                    onChange={(e) => edit((draft) => void (draft[pi].title[code] = e.target.value))}
                    className="inp t-nav mt-1"
                  />
                </label>
              ))}
            </div>

            <ol className="mt-6 flex flex-col gap-6">
              {post.blocks.map((block, bi) => (
                <li key={bi} className="border-t border-[var(--color-rule)] pt-5">
                  <div className="flex items-center gap-3">
                    <span className="t-label t-muted">Абзац {bi + 1}</span>
                    <span className="ms-auto flex gap-2">
                      <button
                        type="button"
                        className="lnk tap t-label"
                        onClick={() => edit((draft) => move(draft[pi].blocks, bi, -1))}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="lnk tap t-label"
                        onClick={() => edit((draft) => move(draft[pi].blocks, bi, 1))}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className="lnk tap t-label"
                        onClick={() => edit((draft) => void draft[pi].blocks.splice(bi, 1))}
                      >
                        Удалить абзац
                      </button>
                    </span>
                  </div>

                  <div className="mt-2 grid gap-2 sm:grid-cols-3">
                    {LANG_TABS.map(([code, label]) => (
                      <label key={code} className="block">
                        <span className="t-label t-muted">{label}</span>
                        <textarea
                          rows={4}
                          value={block.text[code]}
                          onChange={(e) =>
                            edit((draft) => void (draft[pi].blocks[bi].text[code] = e.target.value))
                          }
                          className="inp t-nav mt-1"
                        />
                      </label>
                    ))}
                  </div>

                  <p className="t-label t-muted mt-4">Фото абзаца</p>
                  <div className="mt-2 flex flex-wrap gap-3">
                    {block.photos.map((photo, fi) => (
                      <figure key={photo.src + fi} className="w-28">
                        {/* eslint-disable-next-line @next/next/no-img-element --
                            превью только что загруженного кадра: размеров
                            у него нет, а оптимизировать картинку в рабочем
                            месте одного человека незачем. */}
                        <img src={photo.src} alt="" className="tile aspect-square w-full object-cover" />
                        {/* Порядок кадров стрелками, а не перетаскиванием:
                            их по два-три на абзац, а перетаскивание пришлось
                            бы ещё заставить работать пальцем. */}
                        <div className="mt-1 flex justify-between">
                          <button
                            type="button"
                            className="lnk tap t-label"
                            onClick={() => edit((draft) => move(draft[pi].blocks[bi].photos, fi, -1))}
                          >
                            ←
                          </button>
                          <button
                            type="button"
                            className="lnk tap t-label"
                            onClick={() => edit((draft) => void draft[pi].blocks[bi].photos.splice(fi, 1))}
                          >
                            Убрать
                          </button>
                          <button
                            type="button"
                            className="lnk tap t-label"
                            onClick={() => edit((draft) => move(draft[pi].blocks[bi].photos, fi, 1))}
                          >
                            →
                          </button>
                        </div>
                      </figure>
                    ))}

                    {/* Кадры загружаются сразу, не дожидаясь «Сохранить»:
                        иначе их пришлось бы держать в памяти браузера и
                        отправлять восемью мегабайтами в одном запросе. */}
                    <PhotoPicker
                      onFiles={async (files) => {
                        for (const file of files) {
                          const url = await upload(file)
                          if (url) {
                            edit((draft) => void draft[pi].blocks[bi].photos.push({ src: url }))
                          } else {
                            setNote('Файл не загрузился (только JPG/PNG/WEBP до 8 МБ).')
                          }
                        }
                      }}
                    />
                  </div>
                </li>
              ))}
            </ol>

            <button
              type="button"
              className="btn btn-ghost mt-6"
              onClick={() =>
                edit((draft) =>
                  draft[pi].blocks.push({ text: { ru: '', en: '', ar: '' }, photos: [] }),
                )
              }
            >
              + Абзац
            </button>
          </li>
        ))}
      </ol>
    </div>
  )
}
