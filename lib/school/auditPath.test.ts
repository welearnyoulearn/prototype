import { test } from 'node:test'
import assert from 'node:assert/strict'
import { schoolAuditFieldsFor, SCHOOL_AUDIT_ACTIONS } from './auditPath'

test('maps the audited school routes', () => {
  assert.deepEqual(schoolAuditFieldsFor('PUT', '/api/students/42'), { action: 'student.edit', entityType: 'student', entityId: 42 })
  assert.deepEqual(schoolAuditFieldsFor('post', '/api/exams/7/marks/'), { action: 'marks.save', entityType: 'marks', entityId: 7 })
  assert.deepEqual(schoolAuditFieldsFor('PUT', '/api/attendance'), { action: 'attendance.edit', entityType: 'attendance', entityId: null })
  assert.deepEqual(schoolAuditFieldsFor('POST', '/api/school-admin/staff-accounts/resend'), { action: 'staff.reinvite', entityType: 'staff', entityId: null })
})

test('anything else is not audited', () => {
  assert.equal(schoolAuditFieldsFor('GET', '/api/students/42'), null)
  assert.equal(schoolAuditFieldsFor('POST', '/api/students/42'), null)
  assert.equal(schoolAuditFieldsFor('POST', '/api/platform/schools'), null)
})

test('an id too big for the database is dropped', () => {
  assert.equal(schoolAuditFieldsFor('PUT', '/api/students/99999999999')?.entityId, null)
})

test('every action has a label', () => {
  for (const [, label] of Object.entries(SCHOOL_AUDIT_ACTIONS)) assert.ok(label.length > 0)
})
