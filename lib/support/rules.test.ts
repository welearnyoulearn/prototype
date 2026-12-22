import test from 'node:test'
import assert from 'node:assert/strict'
import { categoriesFor, deskUpdateProblem, newTicketSchema, statusAfterCustomerReply, statusAfterDeskReply, ticketIdFrom, ticketNo } from './rules'

const base = { role: 'parent', category: 'fees', subject: 'Payment not showing', description: 'I paid on Monday but it is not there.' }

test('a ticket number and its id convert both ways', () => {
  assert.equal(ticketNo(24), 'WLYL-1024')
  for (const text of ['WLYL-1024', 'wlyl 1024', '1024', ' wlyl-1024 ']) assert.equal(ticketIdFrom(text), 24, text)
  for (const text of ['Asha', '', 'WLYL-', 'class 10A']) assert.equal(ticketIdFrom(text), null, text)
})

test('only the school office can raise a plan and billing ticket', () => {
  assert.ok(categoriesFor('school-admin').includes('billing'))
  for (const r of ['teacher', 'parent', 'student'] as const) assert.ok(!categoriesFor(r).includes('billing'))
})

test('a new ticket needs a role, a topic, a title and a real description', () => {
  assert.ok(newTicketSchema.safeParse(base).success)
  assert.ok(!newTicketSchema.safeParse({ ...base, subject: 'Hi' }).success)
  assert.ok(!newTicketSchema.safeParse({ ...base, description: '         x' }).success)
  assert.ok(!newTicketSchema.safeParse({ ...base, role: 'platform-admin' }).success)
})

test('a reply moves the ticket to the side that has to act next', () => {
  assert.equal(statusAfterCustomerReply('waiting'), 'open')
  assert.equal(statusAfterCustomerReply('resolved'), 'open')
  assert.equal(statusAfterCustomerReply('in_progress'), 'in_progress')
  assert.equal(statusAfterDeskReply('open', { message: 'Looking into it', internal: false }), 'in_progress')
  assert.equal(statusAfterDeskReply('open', { message: 'Private note', internal: true }), 'open')
})

test('the desk cannot mark a ticket solved or waiting without telling the person', () => {
  assert.ok(deskUpdateProblem('open', { internal: false, status: 'resolved' }))
  assert.ok(deskUpdateProblem('open', { internal: true, message: 'note', status: 'waiting' }))
  assert.equal(deskUpdateProblem('open', { internal: false, message: 'Fixed now.', status: 'resolved' }), null)
})
