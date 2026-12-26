import test from 'node:test'
import assert from 'node:assert/strict'
import { FESTIVAL_PIECES, festivalFor } from './festivals'
import { OUTFITS } from './infiOutfits'
import { QUIZ_STICKERS } from './quizStickers'

const day = (title: string, event_date = '2026-11-08', end_date: string | null = null, event_type = 'holiday') => ({ title, event_date, end_date, event_type })
const key = (title: string) => festivalFor('2026-11-08', [day(title)])?.key ?? null

test('festivals that move are read from the school calendar', () => {
  assert.equal(festivalFor('2026-11-08', []), null)
  const names: Record<string, string> = {
    'Diwali': 'diwali', 'Deepavali Holiday': 'diwali', 'Holi': 'holi', 'Makar Sankranti': 'sankranti', 'Pongal': 'pongal', 'Eid-ul-Fitr': 'eid', 'Bakrid': 'eid',
    'Ugadi (Telugu New Year)': 'ugadi', 'Vinayaka Chavithi': 'ganesh', 'Ganesh Chaturthi': 'ganesh', 'Dasara Holidays': 'dussehra', 'Raksha Bandhan': 'raksha-bandhan',
    'Children’s Day': 'childrens-day', "Children's Day": 'childrens-day', 'Teachers’ Day': 'teachers-day', 'New Year’s Day': 'new-year',
  }
  for (const [title, want] of Object.entries(names)) assert.equal(key(title), want, title)
})
test('ordinary and solemn days are not turned into a party', () => {
  for (const title of ['Holiday', 'Summer holidays', 'Annual Sports Day', 'Good Friday', 'Muharram', 'Ramadan begins', 'New year session begins', 'Ganesh memorial lecture', 'Heidi play']) assert.equal(key(title), null, title)
  for (const type of ['exam', 'meeting']) assert.equal(festivalFor('2026-11-08', [day('Pre-Diwali test', '2026-11-08', null, type)]), null)
  assert.equal(festivalFor('2026-11-09', [day('Diwali')]), null)
})
test('inside a longer break the exact day is not claimed', () => {
  const inBreak = [day('Diwali break', '2026-11-06', '2026-11-10')]
  assert.equal(festivalFor('2026-11-08', inBreak)?.title, 'It’s Diwali time!')
  assert.equal(festivalFor('2026-11-08', [...inBreak, day('Diwali')])?.title, 'Happy Diwali!')
  assert.equal(festivalFor('2026-11-11', inBreak), null)
})
test('days with a fixed date need no calendar', () => {
  assert.equal(festivalFor('2027-08-15', [])?.title, 'Happy Independence Day!')
  assert.equal(festivalFor('2026-12-25', [day('Winter break', '2026-12-20', '2027-01-02')])?.title, 'Merry Christmas!')
  assert.equal(festivalFor('2027-01-01', [day('Christmas holidays', '2026-12-20', '2027-01-02')])?.key, 'new-year')
  assert.equal(festivalFor('2026-12-26', []), null)
})
test('every quiz badge has exactly one outfit', () => {
  assert.deepEqual(OUTFITS.map(o => o.badge).sort(), QUIZ_STICKERS.map(s => s.type).sort())
  assert.equal(new Set(OUTFITS.map(o => o.key)).size, OUTFITS.length)
})
test('every drawing is made of whole paths', () => {
  const shapes = [...OUTFITS.flatMap(o => [...(o.back ?? []), ...(o.head ?? []), ...(o.front ?? [])]), ...Object.values(FESTIVAL_PIECES).flat(2)]
  for (const s of shapes) assert.match(s.d, /^M[\d\s.,MLHVCSQTAZaz-]+$/, s.d)
})
