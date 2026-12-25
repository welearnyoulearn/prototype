import test from 'node:test'
import assert from 'node:assert/strict'
import { auditFieldsFor } from './auditPath'

test('path to action, entity type and first id', () => {
  assert.deepEqual(auditFieldsFor('PATCH', '/api/platform/subjects/12/chapters'),
    { action: 'patch subjects/:id/chapters', entityType: 'subjects', entityId: 12 })
  assert.deepEqual(auditFieldsFor('POST', '/api/platform/help'), { action: 'post help', entityType: 'help', entityId: null })
  assert.deepEqual(auditFieldsFor('DELETE', '/api/platform/quiz-bank/questions/99/'),
    { action: 'delete quiz-bank/questions/:id', entityType: 'quiz-bank', entityId: 99 })
})

test('ids too big for the column are left out, long actions are cut to 50', () => {
  assert.equal(auditFieldsFor('PUT', '/api/platform/x/99999999999').entityId, null)
  assert.ok(auditFieldsFor('POST', '/api/platform/' + 'a'.repeat(80)).action.length <= 50)
})
