import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  bodyVariables, cleanParam, creditsPerMessage, metaTemplateName, paramsFor, rechargeProblem, rechargeQuote, renderBody, sendProblem,
  templateProblem, waPhone, type CreditSettings, type TemplateVariable,
} from './rules'
import { STARTER_TEMPLATE_BODIES } from './schema'

const S: CreditSettings = {
  pricePerCredit: 0.25, gstPercent: 18, creditsUtility: 1, creditsMarketing: 6, minRechargeCredits: 500, maxRechargeCredits: 200000,
  packs: [{ credits: 1000, bonus: 0 }, { credits: 5000, bonus: 250 }],
}

test('a recharge costs credits × price plus GST, in whole paise, and a pack adds its bonus', () => {
  assert.deepEqual(rechargeQuote(1000, S), { credits: 1000, bonus: 0, basePaise: 25000, gstPaise: 4500, totalPaise: 29500 })
  assert.deepEqual(rechargeQuote(5000, S), { credits: 5000, bonus: 250, basePaise: 125000, gstPaise: 22500, totalPaise: 147500 })
  // Not a pack: no bonus. 777 × ₹0.25 = ₹194.25; GST 18% = ₹34.965 → ₹34.97.
  assert.deepEqual(rechargeQuote(777, S), { credits: 777, bonus: 0, basePaise: 19425, gstPaise: 3497, totalPaise: 22922 })
})

test('recharge limits', () => {
  assert.equal(rechargeProblem(1000, S), null)
  assert.match(rechargeProblem(100, S) ?? '', /smallest/)
  assert.match(rechargeProblem(300000, S) ?? '', /largest/)
  assert.ok(rechargeProblem(0, S))
  assert.ok(rechargeProblem(1.5, S))
  assert.match(rechargeProblem(1000, { ...S, pricePerCredit: 0 }) ?? '', /not on sale/)
})

test('a marketing message costs more credits than a utility one', () => {
  assert.equal(creditsPerMessage('UTILITY', S), 1)
  assert.equal(creditsPerMessage('MARKETING', S), 6)
})

const v = (fill: TemplateVariable['fill'], label = 'X'): TemplateVariable => ({ label, example: 'ex', fill })

test('template bodies follow Meta’s rules', () => {
  assert.deepEqual(bodyVariables('Hi {{2}} and {{1}} and {{2}}'), [2, 1])
  assert.equal(templateProblem({ body: 'Dear parent, school is closed on {{1}} for the festival.', variables: [v('typed')] }), null)
  assert.match(templateProblem({ body: 'Dear parent, closed on {{1}} and {{3}} this week.', variables: [v('typed'), v('typed')] }) ?? '', /none missing/)
  assert.match(templateProblem({ body: '{{1}} is closed tomorrow for the festival.', variables: [v('typed')] }) ?? '', /starts or ends/)
  assert.match(templateProblem({ body: 'The school is closed tomorrow for {{1}}', variables: [v('typed')] }) ?? '', /starts or ends/)
  assert.match(templateProblem({ body: 'Dear parent, {{1}} {{2}} is the date.', variables: [v('typed'), v('typed')] }) ?? '', /between two blanks/)
  assert.match(templateProblem({ body: 'Dear parent, closed on {{1}} today.', variables: [] }) ?? '', /label and an example/)
  assert.match(templateProblem({ body: 'Hi {{1}}, {{2}}. {{3}}!', variables: [v('typed'), v('typed'), v('typed')] }) ?? '', /more words/)
  assert.match(templateProblem({ body: 'Dear parent, closed on {{1}} today.', header: 'Notice {{1}}', variables: [v('typed')] }) ?? '', /heading/)
  assert.equal(templateProblem({ body: '', variables: [] }), 'Write the message.')
})

test('every starter template passes the checks', () => {
  for (const t of STARTER_TEMPLATE_BODIES) {
    assert.equal(templateProblem({ body: t.body, variables: t.variables as TemplateVariable[] }), null, t.name)
    assert.match(t.name, /^[a-z0-9_]+$/)
  }
})

test('Meta template names are lower case with underscores', () => {
  assert.equal(metaTemplateName('Fee reminder – Term 2!'), 'wlyl_fee_reminder_term_2')
  assert.equal(metaTemplateName('Sports Day', 's12'), 's12_sports_day')
  assert.equal(metaTemplateName('!!!'), 'wlyl_message')
})

test('blank values lose new lines and long runs of spaces', () => {
  assert.equal(cleanParam('  Line one\nLine two\t end      here  '), 'Line one Line two end   here')
  assert.equal(cleanParam('x'.repeat(600)).length, 500)
})

test('each recipient gets their own names in the blanks', () => {
  const vars = [v('parent_name'), v('student_name'), v('typed'), v('school_name'), v('class_name')]
  const out = paramsFor(vars, ['', '', '14 Jan', '', ''], { phone: '919876543210', name: 'Ravi', parentName: 'Ravi', studentName: 'Anika', className: 'Class 7 A' }, 'Green Valley')
  assert.deepEqual(out, ['Ravi', 'Anika', '14 Jan', 'Green Valley', 'Class 7 A'])
  assert.equal(renderBody('Dear {{1}}, {{2}} of {{5}} is off on {{3}}.', out), 'Dear Ravi, Anika of Class 7 A is off on 14 Jan.')
})

test('a send is refused when a blank is empty or a student message would go to staff', () => {
  const vars = [v('typed', 'Date'), v('student_name')]
  assert.match(sendProblem(vars, [''], { kind: 'parents', scope: 'all' }) ?? '', /Fill in “Date”/)
  assert.match(sendProblem(vars, ['14 Jan'], { kind: 'staff' }) ?? '', /only go to parents/)
  assert.equal(sendProblem(vars, ['14 Jan'], { kind: 'parents', scope: 'all' }), null)
  assert.match(sendProblem([], [], { kind: 'parents', scope: 'classes', classIds: [] }) ?? '', /class/)
})

test('phone numbers become WhatsApp numbers, or null', () => {
  assert.equal(waPhone('98765 43210'), '919876543210')
  assert.equal(waPhone('+91 98765-43210'), '919876543210')
  assert.equal(waPhone('0401234567'), null)
  assert.equal(waPhone('911234567890'), null)
  assert.equal(waPhone(''), null)
  assert.equal(waPhone(null), null)
  assert.equal(waPhone('+1 415 555 0100'), '14155550100')
})

test('credit recharge link ids are told apart from bill, fee and quote links', async () => {
  const { BILL_LINK_ID, QUOTE_LINK_ID, WA_LINK_ID, webhookLinkId } = await import('../cashfreeWebhook')
  assert.ok(WA_LINK_ID.test('wlyl-wa-42-a1b2c3d4e5'))
  assert.ok(!WA_LINK_ID.test('wlyl-bill-42-a1b2c3d4e5'))
  assert.ok(!BILL_LINK_ID.test('wlyl-wa-42-a1b2c3d4e5'))
  assert.ok(!QUOTE_LINK_ID.test('wlyl-wa-42-a1b2c3d4e5'))
  assert.equal(webhookLinkId(JSON.stringify({ data: { link_id: 'wlyl-wa-7-abcdef12' } })).linkId, 'wlyl-wa-7-abcdef12')
})
