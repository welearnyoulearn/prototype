import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeStaffInput } from './staffValidation'

const base = { name: 'Venkat Rao', email: 'venkat@school.test', phone: '9848022334' }

test('#671: a bus driver needs no subject, and grades and subject are cleared', () => {
  const { data, errors } = normalizeStaffInput({ ...base, staff_type: 'bus_driver', teaches_grades: '5,6' })
  assert.deepEqual(errors, [])
  assert.equal(data?.staff_type, 'bus_driver')
  assert.equal(data?.subject, null)
  assert.equal(data?.teaches_grades, null)
})

test('teaching staff still need a subject; unknown types are refused', () => {
  assert.match(normalizeStaffInput({ ...base, staff_type: 'teaching' }).errors.join(), /Subject is required/)
  assert.match(normalizeStaffInput({ ...base, staff_type: 'cook' }).errors.join(), /teaching, non_teaching or bus_driver/)
})
