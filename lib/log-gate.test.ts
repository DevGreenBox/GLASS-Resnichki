/**
 * Журнал при сбоях — первая строка в окне и счётчик (пачка 9а8, М-1).
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { LogGate, skippedNote } from './log-gate.ts'

describe('LogGate: одна строка вида на окно, промолчанные — счётчиком', () => {
  it('3406 одинаковых сбоев за 30 с — одна строка; следующее окно называет, сколько промолчали', () => {
    const gate = new LogGate(60_000)
    let written = 0
    for (let i = 0; i < 3406; i++) if (gate.pass('noanswer', i * 8)) written += 1
    assert.equal(written, 1)
    assert.deepEqual(gate.pass('noanswer', 60_000), { skipped: 3405 })
    // Счётчик начинается заново.
    assert.equal(gate.pass('noanswer', 60_001), null)
    assert.deepEqual(gate.pass('noanswer', 120_000), { skipped: 1 })
  })
  it('разные виды не прячут друг друга', () => {
    const gate = new LogGate(60_000)
    assert.deepEqual(gate.pass('a', 0), { skipped: 0 })
    assert.deepEqual(gate.pass('b', 1), { skipped: 0 })
    assert.equal(gate.pass('a', 2), null)
  })
  it('часы назад — не повод молчать вечно', () => {
    const gate = new LogGate(60_000)
    gate.pass('a', 100_000)
    assert.deepEqual(gate.pass('a', 50_000), { skipped: 0 })
  })
  it('ключей не больше max: старые забываются', () => {
    const gate = new LogGate(60_000, 2)
    gate.pass('a', 0)
    gate.pass('b', 0)
    gate.pass('c', 0)
    assert.deepEqual(gate.pass('a', 1), { skipped: 0 })
  })
  it('хвост строки — только если было что промолчать', () => {
    assert.equal(skippedNote({ skipped: 0 }, 60_000), '')
    assert.equal(skippedNote({ skipped: 12 }, 60_000), ' (+12 таких за прошлые 60 с)')
  })
})
