import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allocateOldestFirst } from './feePayAllocate'

test('a payment fills the oldest bill first', () => {
  assert.deepEqual(allocateOldestFirst(150000, [{ id: 1, balance: 100000 }, { id: 2, balance: 100000 }]),
    { parts: [{ id: 1, amount: 100000 }, { id: 2, amount: 50000 }], left: 0 })
})

test('bills with nothing left are skipped', () => {
  assert.deepEqual(allocateOldestFirst(50000, [{ id: 1, balance: 0 }, { id: 2, balance: 80000 }]),
    { parts: [{ id: 2, amount: 50000 }], left: 0 })
})

test('money no bill can take is left over for a refund', () => {
  assert.deepEqual(allocateOldestFirst(120000, [{ id: 1, balance: 100000 }]), { parts: [{ id: 1, amount: 100000 }], left: 20000 })
  assert.deepEqual(allocateOldestFirst(120000, [{ id: 1, balance: 0 }]), { parts: [], left: 120000 })
  assert.deepEqual(allocateOldestFirst(120000, []), { parts: [], left: 120000 })
})

test('nothing for nothing', () => {
  assert.deepEqual(allocateOldestFirst(0, [{ id: 1, balance: 100 }]), { parts: [], left: 0 })
  assert.deepEqual(allocateOldestFirst(-5, [{ id: 1, balance: 100 }]), { parts: [], left: 0 })
})
