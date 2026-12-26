// Which festival is it today, and how it looks. A festival that moves each year (Diwali, Holi, Eid…) comes only from
// the school's own calendar, so the date is never guessed. Days with a fixed date are known without it.
// The website and the Student app keep the same copy of this file.
import { dot, type Shape } from './infiOutfits'

export type FestivalLook = 'lamps' | 'colours' | 'kites' | 'snow' | 'moon' | 'tricolour' | 'flowers' | 'party'
export type Festival = { key: string; name: string; look: FestivalLook; title: string; line: string }

type Rule = { key: string; name: string; match: RegExp; look: FestivalLook; on?: string; hello?: string; line: string }
const RULES: Rule[] = [
  { key: 'diwali', name: 'Diwali', match: /\b(diwali|deepavali|deepawali|divali)\b/, look: 'lamps', line: 'May your year be full of light and learning.' },
  { key: 'holi', name: 'Holi', match: /\bholi\b/, look: 'colours', line: 'Hope your day is as colourful as you are!' },
  { key: 'sankranti', name: 'Sankranti', match: /\b(sankranti|sankranthi|uttarayan|lohri|bihu)\b/, look: 'kites', line: 'Aim high, like a kite in the wind!' },
  { key: 'pongal', name: 'Pongal', match: /\bpongal\b/, look: 'kites', line: 'Aim high, like a kite in the wind!' },
  { key: 'christmas', name: 'Christmas', match: /\b(christmas|xmas|x-mas)\b/, on: '12-25', look: 'snow', hello: 'Merry Christmas!', line: 'Sharing makes every gift bigger.' },
  { key: 'eid', name: 'Eid', match: /\b(eid|ramzan|bakrid)\b/, look: 'moon', hello: 'Eid Mubarak!', line: 'Wishing you a day full of kindness.' },
  { key: 'republic-day', name: 'Republic Day', match: /\brepublic day\b/, on: '01-26', look: 'tricolour', line: 'Every good learner helps the country grow.' },
  { key: 'independence-day', name: 'Independence Day', match: /\bindependence day\b/, on: '08-15', look: 'tricolour', line: 'Every good learner helps the country grow.' },
  { key: 'gandhi-jayanti', name: 'Gandhi Jayanti', match: /\bgandhi jayant[hi]+\b/, on: '10-02', look: 'tricolour', hello: 'It’s Gandhi Jayanti!', line: 'Small kind acts can change the world.' },
  { key: 'childrens-day', name: 'Children’s Day', match: /\bchildren['’]?s'? day\b/, on: '11-14', look: 'party', line: 'Today is all about you!' },
  { key: 'teachers-day', name: 'Teachers’ Day', match: /\bteacher['’]?s?['’]? day\b/, on: '09-05', look: 'party', line: 'A good day to thank your teachers.' },
  { key: 'new-year', name: 'New Year', match: /\bnew year(['’]?s)?( day| eve)?$/, on: '01-01', look: 'party', line: 'A fresh page. What will you learn first?' },
  { key: 'ugadi', name: 'Ugadi', match: /\b(ugadi|yugadi|gudi padwa)\b/, look: 'flowers', line: 'A new year and new things to learn!' },
  { key: 'onam', name: 'Onam', match: /\bonam\b/, look: 'flowers', line: 'Wishing you a day full of flowers.' },
  { key: 'ganesh', name: 'Ganesh Chaturthi', match: /\b(ganesh|ganesha|vinayaka?|ganapati) (chaturthi|chaturti|chavithi|puja|utsav)\b/, look: 'flowers', line: 'A good day to begin something new.' },
  { key: 'dussehra', name: 'Dussehra', match: /\b(dussehra|dasara|dussera|dushera|vijayadashami|navratri|navaratri|durga puja|bathukamma)\b/, look: 'flowers', line: 'Good always finds a way!' },
  { key: 'raksha-bandhan', name: 'Raksha Bandhan', match: /\b(raksha ?bandhan|rakhi)\b/, look: 'flowers', line: 'A good day to thank someone who looks after you.' },
  { key: 'janmashtami', name: 'Janmashtami', match: /\b(janmashtami|krishnashtami)\b/, look: 'flowers', line: 'Wishing you a joyful day.' },
]

type CalendarDay = { title: string; event_date: string; end_date: string | null; event_type: string }
const hello = (r: Rule) => r.hello ?? `Happy ${r.name}!`

/**
 * Today's festival, or null. A one-day entry is the festival itself. Inside a longer holiday the exact day is not
 * known, so the words only say what time of year it is. An exam or meeting named after a festival is not one.
 */
export function festivalFor(today: string, events: CalendarDay[]): Festival | null {
  const make = (r: Rule, theDay: boolean): Festival => ({ key: r.key, name: r.name, look: r.look, title: theDay ? hello(r) : `It’s ${r.name} time!`, line: r.line })
  const fixed = RULES.find(r => r.on === today.slice(5))
  if (fixed) return make(fixed, true)
  const now = events
    .filter(e => (e.event_type === 'holiday' || e.event_type === 'event') && e.event_date <= today && (e.end_date ?? e.event_date) >= today)
    .map(e => ({ rule: RULES.find(r => r.match.test(e.title.toLowerCase())), oneDay: !e.end_date || e.end_date === e.event_date }))
    .filter((x): x is { rule: Rule; oneDay: boolean } => x.rule !== undefined)
    .sort((a, b) => Number(b.oneDay) - Number(a.oneDay))[0]
  return now ? make(now.rule, now.oneDay) : null
}

// ── The drawings: small pieces in a 40 by 56 box that hang from a string at the middle of the top edge ──
const STRING: Shape = { d: 'M20 0 V12', line: 2.5 }
const petals = (fill: string, middle: string): Shape[] => [
  ...[0, 1, 2, 3, 4, 5].map(i => { const a = (i * Math.PI) / 3; return dot(Math.round((20 + Math.cos(a) * 9) * 10) / 10, Math.round((26 + Math.sin(a) * 9) * 10) / 10, 6.5, fill, 2.5) }),
  dot(20, 26, 6, middle, 2.5),
]
const pennant = (fill: string): Shape[] => [{ d: 'M4 2 H36 L20 38 Z', fill, line: 3 }]
const splash = (fill: string): Shape[] => [{ d: 'M20 6 Q25 14 33 12 Q31 21 38 26 Q30 30 31 40 Q23 36 17 44 Q14 35 5 35 Q10 27 3 20 Q13 20 20 6 Z', fill, line: 3 }, dot(35, 46, 3, fill, 2)]
const kite = (a: string, b: string): Shape[] => [{ d: 'M20 40 Q12 46 20 50 T20 56', line: 2.5 }, { d: 'M20 4 L36 20 L20 40 L4 20 Z', fill: a, line: 3 }, { d: 'M20 4 L36 20 H4 Z', fill: b, line: 3 }]
const balloon = (fill: string): Shape[] => [{ d: 'M20 40 Q14 48 20 56', line: 2.5 }, { d: 'M20 4 C8 4 5 14 6 20 C8 31 15 37 20 38 C25 37 32 31 34 20 C35 14 32 4 20 4 Z', fill, line: 3 }, { d: 'M12 17 Q13 11 18 10', stroke: '#ffffff', line: 3, opacity: 0.8 }]

export const FESTIVAL_PIECES: Record<FestivalLook, Shape[][]> = {
  lamps: [
    [STRING, { d: 'M11 46 L9 55 M20 47 V56 M29 46 L31 55', stroke: '#ff5d8f', line: 3 }, { d: 'M12 12 H28 L37 29 L28 46 H12 L3 29 Z', fill: '#ff9a3d', line: 3 }, { d: 'M20 17 L29 29 L20 41 L11 29 Z', fill: '#ffe27a', line: 2.5 }],
    [{ d: 'M20 6 Q30 19 20 28 Q10 19 20 6 Z', fill: '#ffd23f', line: 3 }, { d: 'M20 15 Q24 21 20 25 Q16 21 20 15 Z', fill: '#ff7a3d', line: 0 }, { d: 'M2 28 Q20 34 38 28 Q35 46 20 46 Q5 46 2 28 Z', fill: '#d9694a', line: 3 }, dot(12, 37, 1.8, '#ffe27a', 0), dot(20, 39, 1.8, '#ffe27a', 0), dot(28, 37, 1.8, '#ffe27a', 0)],
  ],
  colours: [splash('#ff6fae'), splash('#ffd23f'), splash('#5cc8f2'), splash('#7ddfaa'), splash('#b48cf7')],
  kites: [kite('#ff8a7a', '#ffd23f'), kite('#82b6ff', '#ffffff'), kite('#7ddfaa', '#ff8a7a')],
  snow: [
    [STRING, { d: 'M15 11 H25 V17 H15 Z', fill: '#ffd23f', line: 2.5 }, dot(20, 31, 14, '#ff5d5d'), { d: 'M12 28 Q13 21 19 21', stroke: '#ffffff', line: 3, opacity: 0.8 }],
    [STRING, { d: 'M20 10 L25 23 L39 24 L28 33 L32 47 L20 39 L8 47 L12 33 L1 24 L15 23 Z', fill: '#ffd23f', line: 3 }],
    [STRING, { d: 'M15 11 H25 V17 H15 Z', fill: '#ffd23f', line: 2.5 }, dot(20, 31, 14, '#3fae78'), { d: 'M12 28 Q13 21 19 21', stroke: '#ffffff', line: 3, opacity: 0.8 }],
  ],
  moon: [
    [STRING, { d: 'M27 11 A18 18 0 1 0 37 38 A15 15 0 1 1 27 11 Z', fill: '#ffd23f', line: 3 }],
    [STRING, { d: 'M12 20 Q20 6 28 20 Z', fill: '#3fae78', line: 3 }, { d: 'M9 20 H31 L34 40 L28 48 H12 L6 40 Z', fill: '#ffe27a', line: 3 }, { d: 'M20 20 V48 M9 34 H31', line: 2, opacity: 0.45 }],
  ],
  tricolour: [pennant('#ff9a3d'), pennant('#ffffff'), pennant('#3fae78')],
  flowers: [[STRING, ...petals('#ff9a3d', '#ffd23f')], [{ d: 'M20 0 Q34 18 20 46 Q6 18 20 0 Z', fill: '#3fae78', line: 3 }, { d: 'M20 6 V38', line: 2, opacity: 0.4 }], [STRING, ...petals('#ffd23f', '#ff9a3d')]],
  party: [balloon('#ff8a7a'), balloon('#ffd23f'), balloon('#82b6ff'), balloon('#7ddfaa')],
}
