import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SCHOOL_ROLES, schoolCan, schoolPermissionsFor, isSchoolRole, schoolRoleLabel, schoolNavAllowed } from './roles'

const DAY = ['portal', 'students.edit', 'teachers.edit', 'academics', 'fees.collect', 'fees.manage', 'fees.waive',
  'fees.reports', 'expenses', 'notices', 'export']

test('the first three roles keep the whole day-to-day portal; admin and principal keep their extras', () => {
  const extras = (r: string) => schoolPermissionsFor(r).filter(p => !DAY.includes(p))
  for (const r of ['school_admin', 'principal', 'vice_principal']) assert.ok(DAY.every(p => schoolCan(r, p as never)), r)
  assert.deepEqual(extras('school_admin'), ['settings', 'staff.manage', 'fees.year_end', 'plan', 'traffic', 'setup', 'children.chats', 'audit'])
  assert.deepEqual(extras('principal'), ['plan', 'traffic', 'setup', 'children.chats', 'audit'])
  assert.deepEqual(extras('vice_principal'), [])
})

test('the three new roles get only their own area', () => {
  assert.deepEqual(schoolPermissionsFor('accountant'), ['fees.collect', 'fees.reports', 'expenses'])
  assert.deepEqual(schoolPermissionsFor('receptionist'), ['students.edit', 'fees.collect', 'notices'])
  assert.deepEqual(schoolPermissionsFor('academic_coordinator'), ['academics'])
})

test('only the school admin and principal export all data; nobody new waives fees', () => {
  assert.deepEqual(SCHOOL_ROLES.filter(r => schoolCan(r, 'plan')), ['school_admin', 'principal'])
  assert.deepEqual(SCHOOL_ROLES.filter(r => schoolCan(r, 'fees.waive')), ['school_admin', 'principal', 'vice_principal'])
})

test('menu items follow the same table', () => {
  assert.equal(schoolNavAllowed(schoolPermissionsFor('accountant'), 'expenses'), true)
  assert.equal(schoolNavAllowed(schoolPermissionsFor('accountant'), 'students'), false)
  assert.equal(schoolNavAllowed(schoolPermissionsFor('receptionist'), 'students'), true)
  assert.equal(schoolNavAllowed(schoolPermissionsFor('academic_coordinator'), 'exam-schedule'), true)
  assert.equal(schoolNavAllowed(schoolPermissionsFor('academic_coordinator'), 'fee-management'), true)
  assert.equal(schoolNavAllowed(schoolPermissionsFor('academic_coordinator'), 'expenses'), false)
  assert.equal(schoolNavAllowed(schoolPermissionsFor('academic_coordinator'), 'timetable'), true)
  assert.equal(schoolNavAllowed(schoolPermissionsFor('accountant'), 'timetable'), false)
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
  assert.equal(schoolRoleLabel('academic_coordinator'), 'Academic Coordinator')
  assert.equal(schoolRoleLabel('nobody'), 'School Admin')
})
