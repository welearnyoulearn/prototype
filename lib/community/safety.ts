// Student Community (#584): the one check every post, comment and chat message goes through. Pure: used by the
// server and the browser (the compose sheet shows the verdict live). Contact details, links and adult/danger
// wording come from the existing Search and Teacher Chat filters; this file only adds grooming, unkind wording
// and distress phrases. Like those filters it is a short word list, not a content filter: moderators and reports
// catch the rest.
import { checkQuery, matchesFlag, normalise } from '@/lib/studentSearch/safety'
import { SUPPORT_MESSAGE, checkMessage } from '@/lib/teacherChat/rules'

export type BlockCode = 'CONTACT' | 'LINK' | 'GROOMING' | 'ABUSE'
export type CommunityVerdict =
  | { verdict: 'ok' }
  | { verdict: 'block'; code: BlockCode; message: string }
  | { verdict: 'care'; message: string }

const APOS = `['’]?`
// Distress the Search 'support' rule does not already cover.
const CARE = new RegExp(`\\b(can${APOS}t take (this|it) any ?more|no ?one cares about me|nobody cares about me|i${APOS}m useless|i am useless|end it all)\\b`, 'i')
const GROOMING = new RegExp([
  'meet me', 'come alone', 'let\'?s meet (up )?(alone|secretly)',
  'send (me )?(your |ur |a )?(photos?|pics?|pictures?|selfies?)',
  `don${APOS}t tell (your |ur )?(parents?|mom|mum|dad|mother|father|anyone|any ?one|teachers?)`,
  `what${APOS}s your (home )?address`, 'where do you live',
  '(snapchat|snap|insta|instagram|whatsapp|telegram|dm) me', 'add me on (snapchat|snap|insta|instagram|whatsapp|telegram)',
].map(p => `\\b${p}\\b`).join('|'), 'i')
const ABUSE = /\b(stupid|idiot|idiots|loser|losers|dumb|hate you|shut up|ugly)\b/i

export const BLOCK_MESSAGES: Record<BlockCode, string> = {
  CONTACT: 'Keep your details private: don’t share phone numbers, email addresses or ID numbers.',
  LINK: 'Links can’t be shared in Community.',
  GROOMING: 'This isn’t allowed. Never share where you live, send photos or meet someone from online. If someone asks you to, tell a parent or teacher.',
  ABUSE: 'Please keep it kind. This wording isn’t allowed here.',
}

const block = (code: BlockCode): CommunityVerdict => ({ verdict: 'block', code, message: BLOCK_MESSAGES[code] })

export function checkCommunityText(raw: string): CommunityVerdict {
  const text = normalise(raw)
  // Distress first: it is never published, so whatever else the text contains does not matter.
  if (matchesFlag(text, 'support') || CARE.test(text)) return { verdict: 'care', message: SUPPORT_MESSAGE }
  const message = checkMessage(text)
  if (!message.ok) return block(matchesFlag(text, 'personal') ? 'CONTACT' : 'LINK')
  if (GROOMING.test(text)) return block('GROOMING')
  const flag = checkQuery(text)
  if ((flag && flag !== 'personal') || ABUSE.test(text)) return block('ABUSE')
  return { verdict: 'ok' }
}
