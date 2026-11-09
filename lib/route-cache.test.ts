/**
 * Ручки не читают кэш данных Next (повторное ревью 9а8): в ручках Next 16.2.12
 * ответ ждал фоновые обновления протухших записей перед концом
 * (`build/templates/app-route.js` → `pendingWaitUntil` → `pipe-readable.js`), в
 * 16.4 шаблон при серверном `waitUntil` ответ не держит, но обновляются они
 * по-прежнему без нашего таймаута — до 300 с. Сторож — по исходникам
 * ручек: прямой `revalidate`, `next: {…}`, `force-cache`, `unstable_cache` или
 * каталог не в виде `'route'` — провал. Косвенный путь через общий код
 * закрывает `admik()` (lib/render-mode, `liveRouteHandler`).
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const API = join(import.meta.dirname, '..', 'app', 'api')

function routes(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) routes(p, out)
    else if (name === 'route.ts') out.push(p)
  }
  return out
}

describe('ручки не читают кэш данных Next (ответ ждал бы его обновление)', () => {
  const files = routes(API)
  it('ручки найдены', () => {
    assert.ok(files.length >= 5, `найдено ${files.length}`)
  })
  for (const file of files) {
    const name = file.slice(file.indexOf('app/api'))
    it(name, () => {
      // Комментарии не в счёт: в них о кэше рассказывают.
      const code = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '')
      assert.doesNotMatch(code, /\brevalidate\s*:/, 'revalidate в запросе')
      assert.doesNotMatch(code, /\bnext\s*:\s*\{/, 'next: {…} в fetch')
      assert.doesNotMatch(code, /force-cache|unstable_cache|export\s+const\s+revalidate/, 'кэш данных')
      for (const call of code.matchAll(/getCatalog\(([^)]*)\)/g)) {
        assert.match(call[1], /'route'/, `getCatalog(${call[1]}) — каталог в ручке только как 'route'`)
      }
    })
  }
})
