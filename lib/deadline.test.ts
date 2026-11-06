/**
 * Своё ожидание поверх обещания (пачка 9а8 после ревью, Р-2): висящий запрос
 * кэша данных Next не держит отрисовку дольше нашего таймаута.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { withDeadline } from './deadline.ts'

describe('withDeadline', () => {
  it('висящее обещание — TimeoutError через срок, а не через 300 с', async () => {
    const started = Date.now()
    await assert.rejects(withDeadline(new Promise(() => {}), 50), (e: Error) => e.name === 'TimeoutError')
    const took = Date.now() - started
    assert.ok(took >= 45 && took < 1_000, `ждали ${took} мс`)
  })
  it('успело — его ответ; не успело и упало потом — процесс не падает', async () => {
    assert.equal(await withDeadline(Promise.resolve(7), 50), 7)
    let fail: (e: Error) => void = () => {}
    const late = new Promise((_, reject) => (fail = reject))
    await assert.rejects(withDeadline(late, 10), (e: Error) => e.name === 'TimeoutError')
    // Поздняя ошибка брошенного запроса поглощена (иначе node --test упал бы на unhandled rejection).
    fail(new Error('headers timeout'))
    await new Promise((r) => setTimeout(r, 10))
  })
  it('своя ошибка обещания — как есть', async () => {
    await assert.rejects(withDeadline(Promise.reject(new Error('fetch failed')), 1_000), /fetch failed/)
  })
})
