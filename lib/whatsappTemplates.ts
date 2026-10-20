// The WhatsApp template library schools send from. WLYL gets each template approved by Meta ONCE
// (from its single platform number); every school then uses it without any further approval —
// schools only fill in the blanks. Body variables are numbered {{1}}, {{2}}… in Meta's format.
//
// Variable sources:
//   school    — the sending school's name (filled automatically)
//   recipient — the recipient's own name (filled automatically, per person)
//   input     — typed by the school in the composer (same for every recipient)
//
// The rows here seed the whatsapp_templates table (new keys only). After seeding, the database is the
// truth: platform admin records Meta's approval status, the category Meta assigned, and can disable one.

export type TemplateVarSource = 'school' | 'recipient' | 'input'
export type TemplateVar = { key: string; label: string; source: TemplateVarSource; maxLength: number; placeholder?: string; sample: string }
export type TemplateHeader = 'none' | 'image' | 'document'
export type TemplateCategory = 'utility' | 'marketing'
export type TemplateStatus = 'not_submitted' | 'pending' | 'approved' | 'rejected' | 'disabled'

export type TemplateDef = {
  key: string
  metaName: string           // the name in WhatsApp Manager
  title: string
  description: string
  category: TemplateCategory // what we ask Meta for; Meta may assign another on approval
  header: TemplateHeader
  body: string               // Meta format, {{n}} = vars[n-1]
  vars: TemplateVar[]
  sortOrder: number
}

const school: TemplateVar = { key: 'school', label: 'School name', source: 'school', maxLength: 120, sample: 'Sri Vidya High School' }
const recipient: TemplateVar = { key: 'recipient', label: 'Recipient name', source: 'recipient', maxLength: 80, sample: 'Ramesh' }

export const TEMPLATE_LIBRARY: TemplateDef[] = [
  {
    key: 'general_notice', metaName: 'wlyl_general_notice', sortOrder: 1,
    title: 'General notice', description: 'Any short notice to parents, students or staff.',
    category: 'utility', header: 'none',
    body: 'Notice from {{1}}:\n\n{{2}}\n\nPlease contact the school office for any questions.',
    vars: [school, { key: 'message', label: 'Message', source: 'input', maxLength: 600, placeholder: 'Write the notice…', sample: 'School will close at 1 PM on Friday for staff training.' }],
  },
  {
    key: 'notice_with_image', metaName: 'wlyl_notice_image', sortOrder: 2,
    title: 'Notice with picture', description: 'A notice with a poster or photo (JPG/PNG).',
    category: 'utility', header: 'image',
    body: 'Notice from {{1}}:\n\n{{2}}',
    vars: [school, { key: 'message', label: 'Message', source: 'input', maxLength: 600, placeholder: 'Describe the poster or notice…', sample: 'Please see the attached sports day schedule.' }],
  },
  {
    key: 'circular_document', metaName: 'wlyl_circular_document', sortOrder: 3,
    title: 'Circular (PDF)', description: 'Share a circular or form as a PDF.',
    category: 'utility', header: 'document',
    body: '{{1}} has shared a circular: {{2}}. Please read the attached document.',
    vars: [school, { key: 'subject', label: 'Subject', source: 'input', maxLength: 150, placeholder: 'e.g. Revised bus routes', sample: 'Revised bus routes from November' }],
  },
  {
    key: 'holiday', metaName: 'wlyl_holiday', sortOrder: 4,
    title: 'Holiday', description: 'School closed on a date, and when classes resume.',
    category: 'utility', header: 'none',
    body: 'Dear {{1}}, {{2}} will remain closed on {{3}} on account of {{4}}. Classes will resume on {{5}}.',
    vars: [recipient, school,
      { key: 'date', label: 'Closed on', source: 'input', maxLength: 60, placeholder: 'e.g. Friday, 31 October', sample: 'Friday, 31 October' },
      { key: 'reason', label: 'Reason', source: 'input', maxLength: 80, placeholder: 'e.g. Diwali', sample: 'Diwali' },
      { key: 'resume', label: 'Classes resume on', source: 'input', maxLength: 60, placeholder: 'e.g. Monday, 3 November', sample: 'Monday, 3 November' }],
  },
  {
    key: 'exam_schedule', metaName: 'wlyl_exam_schedule', sortOrder: 5,
    title: 'Exam schedule', description: 'When an exam starts, for which classes.',
    category: 'utility', header: 'none',
    body: 'Dear {{1}}, {{2}}: {{3}} for {{4}} begins on {{5}}. {{6}}',
    vars: [recipient, school,
      { key: 'exam', label: 'Exam', source: 'input', maxLength: 80, placeholder: 'e.g. Half-yearly exams', sample: 'Half-yearly exams' },
      { key: 'classes', label: 'For classes', source: 'input', maxLength: 80, placeholder: 'e.g. Classes 6 to 10', sample: 'Classes 6 to 10' },
      { key: 'date', label: 'Starts on', source: 'input', maxLength: 60, placeholder: 'e.g. 10 November', sample: '10 November' },
      { key: 'details', label: 'Details', source: 'input', maxLength: 300, placeholder: 'e.g. The timetable is on the notice board.', sample: 'The timetable is on the notice board.' }],
  },
  {
    key: 'ptm', metaName: 'wlyl_ptm', sortOrder: 6,
    title: 'Parent-teacher meeting', description: 'Invite parents to a PTM.',
    category: 'utility', header: 'none',
    body: 'Dear {{1}}, {{2}} invites you to the parent-teacher meeting for {{3}} on {{4}} at {{5}}. {{6}}',
    vars: [recipient, school,
      { key: 'classes', label: 'For classes', source: 'input', maxLength: 80, placeholder: 'e.g. Class 5', sample: 'Class 5' },
      { key: 'date', label: 'Date', source: 'input', maxLength: 60, placeholder: 'e.g. Saturday, 8 November', sample: 'Saturday, 8 November' },
      { key: 'time', label: 'Time', source: 'input', maxLength: 40, placeholder: 'e.g. 10 AM', sample: '10 AM' },
      { key: 'details', label: 'Details', source: 'input', maxLength: 300, placeholder: 'e.g. Please bring the report card.', sample: 'Please bring the report card.' }],
  },
  {
    key: 'fee_reminder', metaName: 'wlyl_fee_reminder', sortOrder: 7,
    title: 'Fee reminder', description: 'A general reminder that a fee term is due.',
    category: 'utility', header: 'none',
    body: 'Dear {{1}}, this is a reminder from {{2}} that the {{3}} fee is due on {{4}}. {{5}}',
    vars: [recipient, school,
      { key: 'term', label: 'Fee term', source: 'input', maxLength: 60, placeholder: 'e.g. Term 2', sample: 'Term 2' },
      { key: 'date', label: 'Due on', source: 'input', maxLength: 60, placeholder: 'e.g. 15 November', sample: '15 November' },
      { key: 'details', label: 'Details', source: 'input', maxLength: 300, placeholder: 'e.g. Pay at the office or online.', sample: 'Pay at the office or online.' }],
  },
  {
    key: 'timing_change', metaName: 'wlyl_timing_change', sortOrder: 8,
    title: 'Timing change', description: 'New school or bus timings from a date.',
    category: 'utility', header: 'none',
    body: 'Dear {{1}}, from {{2}}, {{3}} timings will be {{4}}. {{5}}',
    vars: [recipient,
      { key: 'date', label: 'From', source: 'input', maxLength: 60, placeholder: 'e.g. 1 December', sample: '1 December' },
      school,
      { key: 'timings', label: 'New timings', source: 'input', maxLength: 100, placeholder: 'e.g. 8:30 AM to 3:00 PM', sample: '8:30 AM to 3:00 PM' },
      { key: 'details', label: 'Details', source: 'input', maxLength: 300, placeholder: 'e.g. Bus pickup is 15 minutes earlier.', sample: 'Bus pickup is 15 minutes earlier.' }],
  },
  {
    key: 'event', metaName: 'wlyl_event', sortOrder: 9,
    title: 'Event / celebration', description: 'Annual day, sports day, festival celebrations.',
    category: 'marketing', header: 'none',
    body: 'Dear {{1}}, {{2}} warmly invites you to {{3}} on {{4}}. {{5}}',
    vars: [recipient, school,
      { key: 'event', label: 'Event', source: 'input', maxLength: 80, placeholder: 'e.g. Annual Day', sample: 'Annual Day' },
      { key: 'date', label: 'Date and time', source: 'input', maxLength: 80, placeholder: 'e.g. 20 December, 5 PM', sample: '20 December, 5 PM' },
      { key: 'details', label: 'Details', source: 'input', maxLength: 300, placeholder: 'e.g. Venue: school auditorium.', sample: 'Venue: school auditorium.' }],
  },
]

export const TEMPLATE_BY_KEY = new Map(TEMPLATE_LIBRARY.map(t => [t.key, t]))

// WhatsApp rejects a variable containing a newline, a tab or more than four spaces in a row, and an
// empty one. Typed text is flattened to one line rather than refused.
export function cleanParam(raw: string, maxLength: number): string {
  return raw.replace(/[\r\n\t]+/g, ' · ').replace(/ {2,}/g, ' ').trim().slice(0, maxLength)
}

// Fills a template for one recipient: Meta's ordered body params and the human-readable text.
export function fillTemplate(
  t: Pick<TemplateDef, 'body' | 'vars'>,
  values: { school: string; recipient: string; inputs: Record<string, string> },
): { params: string[]; text: string } {
  const params = t.vars.map(v => {
    const raw = v.source === 'school' ? values.school : v.source === 'recipient' ? values.recipient : (values.inputs[v.key] ?? '')
    return cleanParam(raw, v.maxLength) || '-'
  })
  const text = t.body.replace(/\{\{(\d+)\}\}/g, (_, n: string) => params[Number(n) - 1] ?? '')
  return { params, text }
}

// What's missing from the composer's inputs, in the template's own words.
export function missingInputs(t: Pick<TemplateDef, 'vars'>, inputs: Record<string, string>): string[] {
  return t.vars.filter(v => v.source === 'input' && !cleanParam(inputs[v.key] ?? '', v.maxLength)).map(v => v.label)
}
