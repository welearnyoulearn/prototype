import test from 'node:test'
import assert from 'node:assert/strict'
import { helpGuideInputSchema, searchGuides } from './guides'
import { SEED_GUIDES } from './seedGuides'

const docs = SEED_GUIDES.map(g => ({ ...g, body: g.steps.map(s => s.text).join('\n') }))
const top = (audience: string, q: string) => searchGuides(docs.filter(d => d.audience === audience), q)[0]?.slug

test('every starter guide is valid and has its own address', () => {
  for (const g of SEED_GUIDES) assert.ok(helpGuideInputSchema.safeParse(g).success, g.slug)
  assert.equal(new Set(SEED_GUIDES.map(g => g.slug)).size, SEED_GUIDES.length)
})

test('questions as people type them find the right guide', () => {
  const cases: [string, string, string][] = [
    ['school-admin', 'how to raise a ticket', 'school-get-help-and-raise-a-ticket'],
    ['school-admin', 'promote students to next class', 'year-rollover'],
    ['school-admin', 'give discount to a student', 'give-a-fee-waiver'],
    ['school-admin', 'print report card', 'print-report-cards'],
    ['school-admin', 'who has not paid fees', 'see-who-has-not-paid'],
    ['school-admin', 'teacher forgot password', 'reset-teacher-login'],
    ['teacher', 'I marked attendance wrong', 'teacher-correct-attendance'],
    ['teacher', 'no classes assigned', 'teacher-no-classes'],
    ['parent', 'I have two children', 'parent-more-than-one-child'],
    ['parent', 'payment not showing', 'parent-payment-not-showing'],
    ['parent', 'change language to telugu', 'parent-app-telugu'],
    ['student', 'where are my marks', 'student-see-marks'],
    ['student', 'delete my account', 'student-app-delete-account'],
  ]
  for (const [who, q, slug] of cases) assert.equal(top(who, q), slug, `${who}: ${q}`)
})
