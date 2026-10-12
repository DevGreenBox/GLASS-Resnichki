'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

/**
 * Вход в админку блога: одно поле, один пароль.
 *
 * Логина нет — пользователь здесь один, и поле «имя» было бы ритуалом. После
 * успешного входа страница не перерисовывается на клиенте, а перезапрашивается
 * через `router.refresh()`: решение «вход или редактор» принимает сервер по
 * cookie, и только он знает, что внутри.
 *
 * Сообщение об ошибке одно и не уточняет, что именно не так: других вариантов,
 * кроме неверного пароля, у этой формы нет.
 */
export function AdminLogin() {
  const router = useRouter()
  const [password, setPassword] = useState('')
  const [bad, setBad] = useState(false)
  const [sending, setSending] = useState(false)

  return (
    <form
      className="mx-auto mt-24 flex max-w-sm flex-col gap-4 px-6"
      onSubmit={async (e) => {
        e.preventDefault()
        setSending(true)
        setBad(false)
        try {
          const res = await fetch('/api/admin/login', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ password }),
          })
          if (res.ok) router.refresh()
          else setBad(true)
        } catch {
          setBad(true)
        } finally {
          setSending(false)
        }
      }}
    >
      <h1 className="t-h3">Админка · Блог</h1>
      <input
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        autoComplete="current-password"
        placeholder="Пароль"
        aria-label="Пароль"
        className="inp t-nav"
        autoFocus
      />
      <button type="submit" className="btn btn-wide" disabled={sending || !password}>
        {sending ? 'Вход…' : 'Войти'}
      </button>
      {/* Единственный цвет на всей витрине: ошибку входа монохромом не
          отличить от подсказки, а перепутать её здесь нельзя. */}
      {bad ? (
        <p className="t-label" style={{ color: '#c0392b' }}>
          Неверный пароль.
        </p>
      ) : null}
    </form>
  )
}
