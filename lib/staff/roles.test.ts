import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { ALL_PERMISSIONS, ROLES, STAFF_ROLES, can, canManage, canOpenPage, manageableRoles, pagePermission } from './roles'
import { demoSchema } from './demo'
import { TICKET_TEAMS, deskUpdateProblem, nextLevel, teamForCategory } from '../support/rules'

test('founders can do everything; no role can do nothing', () => {
  assert.ok(ALL_PERMISSIONS.every(p => can('founder', p)))
  for (const none of [null, undefined, 'ceo' as never]) assert.ok(!ALL_PERMISSIONS.some(p => can(none, p)))
})

test('only founders change prices or delete schools', () => {
  for (const r of STAFF_ROLES.filter(r => r !== 'founder')) assert.ok(!can(r, 'pricing') && !can(r, 'schools.delete'), r)
})

test('nobody can hand out more access than they have, or manage their own level', () => {
  for (const actor of STAFF_ROLES.filter(r => r !== 'founder')) for (const target of manageableRoles(actor)) {
    assert.ok(ROLES[target].rank < ROLES[actor].rank, `${actor} → ${target}`)
    assert.ok(ROLES[target].can.every(p => can(actor, p)), `${actor} → ${target}`)
  }
  assert.deepEqual(manageableRoles('founder'), [...STAFF_ROLES])
  assert.deepEqual(manageableRoles('manager'), ['onboarding', 'support'])
  assert.deepEqual(manageableRoles('sales_manager'), ['sales'])
  assert.deepEqual(manageableRoles('support'), [])
  assert.ok(!canManage('senior_manager', 'founder') && !canManage('senior_manager', 'senior_manager') && canManage('senior_manager', 'finance'))
})

test('every role can open its own first page, and every admin page has a permission', () => {
  for (const r of STAFF_ROLES) assert.ok(canOpenPage(r, ROLES[r].home), r)
  const pages = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? pages(join(dir, e.name)) : e.name === 'page.tsx' ? [dir] : [])
  const root = join(process.cwd(), 'app/platform-admin')
  for (const p of pages(root)) {
    const path = '/platform-admin' + p.slice(root.length).replaceAll('\\', '/')
    assert.ok(pagePermission(path), path)
  }
  assert.equal(pagePermission('/platform-admin/new-page'), null)
  assert.equal(pagePermission('/platform-admin/schools/12'), 'schools.view')
})

test('every platform API is guarded by a named permission', () => {
  const root = join(process.cwd(), 'app/api/platform')
  const routes = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('route.ts')).map(f => f.replaceAll('\\', '/'))
  assert.ok(routes.length > 50)
  for (const f of routes.filter(f => f !== 'me/route.ts')) assert.match(readFileSync(join(root, f), 'utf8'), /requirePlatformAdmin\((\[?'|need\b)/, f)
})

test('the demo school may never be the live website', () => {
  const demo = (site_url: string) => demoSchema.safeParse({ site_url, school_name: 'Demo', logins: [{ role: 'parent', login: 'a', password: 'b' }] })
  for (const bad of ['https://welearnyoulearn.com', 'https://WWW.welearnyoulearn.com/login', 'https://admin.welearnyoulearn.com.', 'http://test.example.com', 'javascript:alert(1)', 'x']) assert.ok(!demo(bad).success, bad)
  assert.equal(demo('https://test.example.com/a?b=1').data?.site_url, 'https://test.example.com')
})

test('the Sales section is only for sales, the sales manager and the people above them (#597)', () => {
  for (const p of ['sales.quotes', 'sales.quotes.all', 'sales.approve', 'sales.kit', 'sales.kit.edit', 'sales.settings'] as const) {
    assert.deepEqual(STAFF_ROLES.filter(r => can(r, p) && !['founder', 'senior_manager', 'sales_manager', 'sales'].includes(r)), [], p)
  }
  assert.ok(can('sales', 'sales.quotes') && !can('sales', 'sales.quotes.all') && !can('sales', 'sales.approve') && !can('sales', 'sales.kit.edit'))
  assert.ok(can('sales_manager', 'sales.approve') && can('sales_manager', 'sales.quotes.all') && !can('sales_manager', 'sales.settings'))
  assert.ok(canOpenPage('sales', '/platform-admin/sales/quotes/12') && canOpenPage('sales', '/platform-admin/sales/kit'))
  assert.ok(!canOpenPage('sales', '/platform-admin/sales/settings') && !canOpenPage('finance', '/platform-admin/sales'))
})

test('sales adds schools but cannot edit them or open their records', () => {
  assert.ok(can('sales', 'schools.add') && !can('sales', 'schools.onboard') && !can('sales', 'schools.data') && !can('sales', 'schools.plan'))
})

test('ticket teams are staff roles that can work on tickets', () => {
  for (const t of TICKET_TEAMS) assert.ok(can(t, 'tickets'), t)
  assert.equal(teamForCategory('billing'), 'finance')
  assert.equal(teamForCategory('fees'), 'support')
})

test('a ticket goes up one level at a time and always with a private note', () => {
  assert.deepEqual([null, 'manager', 'senior_manager', 'founder'].map(l => nextLevel(l as never)), ['manager', 'senior_manager', 'founder', null])
  assert.match(deskUpdateProblem('open', { escalated_to: 'manager', internal: false })!, /private note/)
  assert.match(deskUpdateProblem('open', { escalated_to: 'manager', message: 'x', internal: false })!, /private note/)
  assert.equal(deskUpdateProblem('open', { escalated_to: 'manager', message: 'x', internal: true }), null)
  assert.match(deskUpdateProblem('closed', { escalated_to: 'manager', message: 'x', internal: true })!, /closed/)
})
