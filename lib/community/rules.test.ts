// npx tsx --test lib/community/rules.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { checkCommunityText } from './safety'
import { bandFromGrade, chatOpen, displayName, friendAction, parentVote, similarTerms, type Friendship } from './rules'

const verdict = (t: string) => checkCommunityText(t)
const code = (t: string) => { const v = verdict(t); return v.verdict === 'block' ? v.code : v.verdict }

test('ordinary schoolwork passes', () => {
  for (const t of ['How do I find the area of a triangle?', 'Photosynthesis needs sunlight and water.', 'Can someone explain drug abuse prevention for my EVS project?']) {
    assert.deepEqual(verdict(t), { verdict: 'ok' }, t)
  }
})

test('contact details are blocked, in any digits', () => {
  assert.equal(code('call me on 9876543210'), 'CONTACT')
  assert.equal(code('my mail is anaya.r@gmail.com'), 'CONTACT')
  assert.equal(code('నా నంబర్ ౯౮౭౬౫౪౩౨౧౦'), 'CONTACT') // Telugu digits
  assert.equal(code('मेरा नंबर ९८७६५४३२१० है'), 'CONTACT') // Devanagari digits
})

test('links are blocked', () => {
  assert.equal(code('see https://example.com/notes'), 'LINK')
  assert.equal(code('go to mynotes.in for answers'), 'LINK')
})

test('grooming wording is blocked', () => {
  for (const t of ['meet me after school', 'come alone to the park', 'send me your photo', 'send your pic', 'don’t tell your parents about this', "don't tell anyone", 'what’s your address?', 'snapchat me', 'add me on insta']) {
    assert.equal(code(t), 'GROOMING', t)
  }
})

test('unkind and adult wording is blocked as ABUSE', () => {
  for (const t of ['you are stupid', 'what an idiot', 'loser', 'I hate you', 'watch porn']) assert.equal(code(t), 'ABUSE', t)
})

test('distress is care, with the helplines', () => {
  for (const t of ['I want to die', 'i will kill myself', 'I can’t take this anymore', 'no one cares about me', 'I am useless', 'I just want to end it all', 'నేను చనిపోవాలని ఉంది']) {
    const v = verdict(t)
    assert.equal(v.verdict, 'care', t)
    if (v.verdict === 'care') { assert.match(v.message, /14416/); assert.match(v.message, /1098/) }
  }
  // Care wins over a phone number: it is never published either way.
  assert.equal(code('I want to die call 9876543210'), 'care')
})

test('band from grade', () => {
  for (const g of ['1', 'Class 3', '5th']) assert.equal(bandFromGrade(g), 1, g)
  for (const g of ['6', 'Grade 7', '8', 'Nursery', 'LKG', '', null, '13']) assert.equal(bandFromGrade(g), 2, String(g))
  for (const g of ['9', 'Std 10', '11', '12th']) assert.equal(bandFromGrade(g), 3, g)
})

test('chat is open 06:00–21:00 IST', () => {
  const ist = (h: number, m = 0) => new Date(Date.UTC(2026, 0, 1, h, m) - 330 * 60_000)
  assert.equal(chatOpen(ist(5, 59)), false)
  assert.equal(chatOpen(ist(6, 0)), true)
  assert.equal(chatOpen(ist(13, 30)), true)
  assert.equal(chatOpen(ist(20, 59)), true)
  assert.equal(chatOpen(ist(21, 0)), false)
  assert.equal(chatOpen(ist(0, 30)), false)
})

test('display name is first name and last initial', () => {
  assert.equal(displayName('Anaya Reddy Kumar'), 'Anaya K.')
  assert.equal(displayName(' Ravi '), 'Ravi')
  assert.equal(displayName(''), 'Student')
})

test('similar terms are the three longest words of 4+ letters', () => {
  assert.deepEqual(similarTerms('What is photosynthesis in green plants?'), ['photosynthesis', 'plants', 'green'])
  assert.deepEqual(similarTerms('is it ok'), [])
})

test('friendship transitions', () => {
  const f = (status: Friendship['status']): Friendship => ({ status, requesterId: 1, addresseeId: 2 })
  assert.equal(friendAction(f('pending'), 2, 'accept'), 'awaiting_parents')
  assert.equal(friendAction(f('pending'), 1, 'accept'), null) // cannot accept your own request
  assert.equal(friendAction(f('pending'), 3, 'block'), null) // not part of it
  assert.equal(friendAction(f('pending'), 1, 'cancel'), 'declined')
  assert.equal(friendAction(f('pending'), 2, 'decline'), 'declined')
  assert.equal(friendAction(f('awaiting_parents'), 1, 'decline'), 'declined')
  assert.equal(friendAction(f('approved'), 1, 'unfriend'), 'declined')
  assert.equal(friendAction(f('approved'), 2, 'block'), 'blocked')
  assert.equal(friendAction(f('blocked'), 1, 'unfriend'), null)

  const waiting = { status: 'awaiting_parents' as const, requesterOk: false, addresseeOk: false }
  const one = parentVote(waiting, { requester: true, addressee: false }, true)
  assert.deepEqual(one, { status: 'awaiting_parents', requesterOk: true, addresseeOk: false })
  assert.deepEqual(parentVote(one!, { requester: false, addressee: true }, true), { status: 'approved', requesterOk: true, addresseeOk: true })
  assert.equal(parentVote(waiting, { requester: false, addressee: true }, false)?.status, 'declined')
  assert.equal(parentVote({ ...waiting, status: 'pending' }, { requester: true, addressee: false }, true), null)
  assert.equal(parentVote(waiting, { requester: false, addressee: false }, true), null)
})
