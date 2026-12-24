import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SCHOOL_ROLES, schoolCan, schoolPermissionsFor, isSchoolRole, schoolRoleLabel } from './roles'

test('today\'s three roles keep what they could do before; the activity log is new for admin and principal', () => {
  assert.deepEqual(schoolPermissionsFor('school_admin'),
    ['portal', 'settings', 'staff.manage', 'fees.year_end', 'plan', 'traffic', 'setup', 'children.chats', 'audit'])
  assert.deepEqual(schoolPermissionsFor('principal'), ['portal', 'plan', 'traffic', 'setup', 'children.chats', 'audit'])
  assert.deepEqual(schoolPermissionsFor('vice_principal'), ['portal'])
})

test('only the school admin manages staff, settings and year-end fees', () => {
  for (const p of ['staff.manage', 'settings', 'fees.year_end'] as const) {
    assert.deepEqual(SCHOOL_ROLES.filter(r => schoolCan(r, p)), ['school_admin'])
  }
})

test('unknown roles, teachers and WLYL staff get nothing here', () => {
  for (const r of [null, undefined, '', 'teacher', 'parent', 'platform_admin', 'founder']) {
    assert.equal(isSchoolRole(r), false)
    assert.equal(schoolCan(r, 'portal'), false)
    assert.deepEqual(schoolPermissionsFor(r), [])
  }
})

test('any one permission in a list is enough', () => {
  assert.equal(schoolCan('vice_principal', ['plan', 'portal']), true)
  assert.equal(schoolCan('vice_principal', ['plan', 'traffic']), false)
})

test('labels', () => {
  assert.equal(schoolRoleLabel('vice_principal'), 'Vice Principal')
  assert.equal(schoolRoleLabel('nobody'), 'School Admin')
})
