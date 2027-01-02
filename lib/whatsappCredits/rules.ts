// WhatsApp credits (#696): the pure rules, with no imports, so they can be unit-tested on their own.
// Money is in paise (whole numbers) everywhere here; credits are whole numbers.

export const TEMPLATE_CATEGORIES = ['UTILITY', 'MARKETING'] as const
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number]

// What a school picks from: the kind only groups the library on screen.
export const TEMPLATE_KINDS = ['holiday', 'fee', 'exam', 'event', 'notice', 'other'] as const
export type TemplateKind = (typeof TEMPLATE_KINDS)[number]

// Where each {{n}} gets its value when a school sends: typed once for everyone, or filled for each recipient.
export const VARIABLE_FILLS = ['typed', 'student_name', 'parent_name', 'class_name', 'school_name', 'recipient_name'] as const
export type VariableFill = (typeof VARIABLE_FILLS)[number]
export type TemplateVariable = { label: string; example: string; fill: VariableFill }

// Who a campaign goes to.
export type Audience =
  | { kind: 'parents'; scope: 'all' }
  | { kind: 'parents'; scope: 'classes'; classIds: number[] }
  | { kind: 'parents'; scope: 'students'; studentIds: number[] }
  | { kind: 'staff' }

// Fills that need a student behind the message, so they can't go to staff.
export const STUDENT_FILLS: readonly VariableFill[] = ['student_name', 'parent_name', 'class_name']

export type CreditSettings = {
  pricePerCredit: number      // rupees, e.g. 0.25
  gstPercent: number          // e.g. 18
  creditsUtility: number      // credits one UTILITY message costs
  creditsMarketing: number    // credits one MARKETING message costs
  minRechargeCredits: number
  maxRechargeCredits: number
  packs: { credits: number; bonus: number }[]
}

export const paise = (rupees: number) => Math.round(rupees * 100)

export function creditsPerMessage(category: TemplateCategory, s: Pick<CreditSettings, 'creditsUtility' | 'creditsMarketing'>): number {
  return category === 'MARKETING' ? s.creditsMarketing : s.creditsUtility
}

export type RechargeQuote = { credits: number; bonus: number; basePaise: number; gstPaise: number; totalPaise: number }

// What a recharge of `credits` costs. A pack with exactly that many credits adds its bonus credits for free.
export function rechargeQuote(credits: number, s: CreditSettings): RechargeQuote {
  const pack = s.packs.find(p => p.credits === credits)
  const basePaise = Math.round(credits * s.pricePerCredit * 100)
  const gstPaise = Math.round(basePaise * s.gstPercent / 100)
  return { credits, bonus: pack?.bonus ?? 0, basePaise, gstPaise, totalPaise: basePaise + gstPaise }
}

// null when a school may buy this many credits, else why not.
export function rechargeProblem(credits: number, s: CreditSettings): string | null {
  if (!Number.isInteger(credits) || credits <= 0) return 'Choose how many credits to buy.'
  if (credits < s.minRechargeCredits) return `The smallest recharge is ${s.minRechargeCredits} credits.`
  if (credits > s.maxRechargeCredits) return `The largest recharge is ${s.maxRechargeCredits} credits. Buy more in two goes, or ask WLYL.`
  if (!(s.pricePerCredit > 0)) return 'WhatsApp credits are not on sale yet.'
  return null
}

// ── Templates ───────────────────────────────────────────────────────────────

const VAR = /\{\{\s*(\d+)\s*\}\}/g

// The variable numbers a body uses, in order of first use.
export function bodyVariables(body: string): number[] {
  const seen: number[] = []
  for (const m of body.matchAll(VAR)) {
    const n = Number(m[1])
    if (!seen.includes(n)) seen.push(n)
  }
  return seen
}

// Meta's rules for a template body we can check before sending it for approval. null when it is fine.
export function templateProblem(t: { body: string; header?: string | null; footer?: string | null; variables: TemplateVariable[] }): string | null {
  const body = t.body.trim()
  if (!body) return 'Write the message.'
  if (body.length > 1024) return 'The message can be at most 1024 characters.'
  const nums = bodyVariables(body)
  const sorted = [...nums].sort((a, b) => a - b)
  if (sorted.some((n, i) => n !== i + 1)) return 'Number the blanks {{1}}, {{2}}, {{3}} and so on, with none missing.'
  if (nums.length !== t.variables.length) return `The message has ${nums.length} blank${nums.length === 1 ? '' : 's'}; give each one a label and an example.`
  if (/^\{\{\s*\d+\s*\}\}/.test(body) || /\{\{\s*\d+\s*\}\}$/.test(body)) return 'WhatsApp does not accept a message that starts or ends with a blank. Add words before and after it.'
  if (/\{\{\s*\d+\s*\}\}\s*\{\{\s*\d+\s*\}\}/.test(body)) return 'Put some words between two blanks.'
  if (t.variables.some(v => !v.label.trim() || !v.example.trim())) return 'Give every blank a label and an example.'
  if (nums.length > 0 && body.replace(VAR, '').trim().split(/\s+/).length < nums.length * 2 + 1) return 'WhatsApp needs more words around the blanks. Add a sentence or two.'
  if (t.header && (t.header.length > 60 || /\{\{/.test(t.header))) return 'The heading can be at most 60 characters, with no blanks.'
  if (t.footer && (t.footer.length > 60 || /\{\{/.test(t.footer))) return 'The footer can be at most 60 characters, with no blanks.'
  return null
}

// A name Meta accepts: lower case letters, digits and underscores.
export function metaTemplateName(label: string, prefix = 'wlyl'): string {
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60)
  return `${prefix}_${slug || 'message'}`
}

// A value going into a blank. WhatsApp refuses new lines, tabs and more than four spaces in a row in a blank.
export function cleanParam(v: string): string {
  return v.replace(/ *[\r\n\t]+ */g, ' ').replace(/ {4,}/g, '   ').trim().slice(0, 500)
}

// The message as the parent will read it.
export function renderBody(body: string, values: readonly string[]): string {
  return body.replace(VAR, (_m, n: string) => values[Number(n) - 1] ?? `{{${n}}}`)
}

export type Recipient = { phone: string; name: string; studentName?: string | null; parentName?: string | null; className?: string | null }

// The values of every blank for one recipient, in order.
export function paramsFor(vars: readonly TemplateVariable[], typed: readonly string[], r: Recipient, schoolName: string): string[] {
  return vars.map((v, i) => {
    switch (v.fill) {
      case 'typed': return cleanParam(typed[i] ?? '')
      case 'student_name': return cleanParam(r.studentName || 'your child')
      case 'parent_name': return cleanParam(r.parentName || r.name || 'Parent')
      case 'class_name': return cleanParam(r.className || 'your child’s class')
      case 'school_name': return cleanParam(schoolName)
      case 'recipient_name': return cleanParam(r.name || 'Sir/Madam')
    }
  })
}

// null when the audience and the typed values fit the template, else why not.
export function sendProblem(vars: readonly TemplateVariable[], typed: readonly string[], audience: Audience): string | null {
  for (let i = 0; i < vars.length; i++) {
    if (vars[i].fill === 'typed' && !cleanParam(typed[i] ?? '')) return `Fill in “${vars[i].label}”.`
  }
  if (audience.kind === 'staff' && vars.some(v => STUDENT_FILLS.includes(v.fill))) return 'This message names a student, so it can only go to parents.'
  if (audience.kind === 'parents' && audience.scope === 'classes' && audience.classIds.length === 0) return 'Choose at least one class.'
  if (audience.kind === 'parents' && audience.scope === 'students' && audience.studentIds.length === 0) return 'Choose at least one student.'
  return null
}

// Digits with the country code, as WhatsApp wants them; a bare 10-digit number is Indian. null when it can't be a mobile.
export function waPhone(raw: string | null | undefined): string | null {
  const digits = (raw ?? '').replace(/\D/g, '')
  if (digits.length === 10) return /^[6-9]/.test(digits) ? `91${digits}` : null
  if (digits.length === 12 && digits.startsWith('91')) return /^91[6-9]/.test(digits) ? digits : null
  return digits.length > 10 && digits.length <= 15 ? digits : null
}
