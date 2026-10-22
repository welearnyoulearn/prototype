// EVERY WhatsApp template WLYL sends, in one set (DOCS/WHATSAPP-TEMPLATES.md is generated from this by
// `npx tsx scripts/whatsapp-templates-doc.ts`). Each entry is exactly what to create in WhatsApp Manager:
// name, category, language, header, body (Meta's positional {{1}}, {{2}}… in the order we send them),
// sample values for Meta's review, and buttons. The texts come from the code that sends them, so this
// list can't drift from what is actually sent:
//   system   — lib/whatsapp.ts WHATSAPP_TEMPLATES (accounts, passwords); charged to the school's credit
//   otp      — sendWhatsappOtp (parent password reset code); Authentication; charged to the school
//   wlyl     — lib/whatsapp.ts PLATFORM_TEMPLATES (plan payment, invoice, welcome); paid by WLYL
//   composer — lib/whatsappTemplates.ts TEMPLATE_LIBRARY (notices schools send); charged to the school
import { PLATFORM_TEMPLATES, WHATSAPP_TEMPLATES, type PlatformTemplate, type WhatsappTemplateName } from './whatsapp'
import { categoryForTemplate } from './whatsappWallet'
import { TEMPLATE_LIBRARY } from './whatsappTemplates'

export type CatalogEntry = {
  name: string
  group: 'system' | 'otp' | 'wlyl' | 'composer'
  category: 'utility' | 'marketing' | 'authentication'
  language: string
  header: 'none' | 'image' | 'document'
  body: string
  samples: string[]                 // one per {{n}}, in order
  buttons: { type: 'url' | 'copy_code'; text: string; url?: string; sample?: string }[]
  paidBy: 'school' | 'wlyl'
  purpose: string
}

const LANG = process.env.WHATSAPP_TEMPLATE_LANG || 'en'
const SITE = 'https://welearnyoulearn.com'

// {{school_name}}-style text → Meta's positional {{1}}…, in the order the code sends the parameters.
function positional(text: string, params: string[]): string {
  return params.reduce((t, p, i) => t.split(`{{${p}}}`).join(`{{${i + 1}}}`), text)
}

const SYSTEM_SAMPLES: Record<string, string> = {
  student_name: 'Asha', parent_name: 'Ramesh', staff_name: 'Priya', name: 'Asha', school_name: 'Sri Vidya High School',
  login: 'asha.r@srividya', temp_password: 'Xy7#kP2q', login_url: `${SITE}/student/login`, reset_url: `${SITE}/reset-password?token=abc123`,
  field: 'mobile number', new_value: '98765 43210',
  role: 'Principal', invite_url: `${SITE}/reset-password?token=abc123`, hours: '72',
}
const SYSTEM_PURPOSE: Record<WhatsappTemplateName, string> = {
  student_credentials: 'A student’s login details', parent_credentials: 'A parent’s login details for their child', staff_credentials: 'A staff member’s login details',
  staff_reactivated: 'A staff account reactivated with a new password', student_removed: 'A student account deactivated', staff_removed: 'A staff account deactivated',
  contact_info_changed: 'Login email / mobile changed by the school', password_reset: 'Password reset link',
  staff_invite: 'A new school staff account (principal, vice principal, admin): set-password link',
}
const WLYL_SAMPLES: Record<string, string> = {
  school_name: 'Sri Vidya High School', plan: 'Plan · Standard 2026–27', amount: '₹11,800.00', due: 'to activate your account',
  valid_until: '21 October 2027', invoice_number: 'WLYL-P-2026-42', login_id: 'admin@srividya.in', contact_name: 'Kowsik (WLYL)', support: '+91 90000 00000 · support@welearnyoulearn.com',
}
const WLYL_META: Record<PlatformTemplate, { header: CatalogEntry['header']; button: CatalogEntry['buttons'][number] | null; purpose: string }> = {
  plan_payment_link: { header: 'none', button: { type: 'url', text: 'Pay now', url: `${SITE}/{{1}}`, sample: 'pay/AbCdEfGhIjKlMnOpQrStUvWxYz012345' }, purpose: 'Plan payment link to the school admin and accountant (onboarding, renewals, "send link again")' },
  plan_payment_received: { header: 'document', button: null, purpose: 'Payment received, with the tax invoice PDF attached' },
  school_welcome: { header: 'none', button: { type: 'url', text: 'Sign in', url: `${SITE}/{{1}}`, sample: 'reset-password?token=abc123' }, purpose: 'Welcome after the first payment: setup checklist and the admin’s sign-in link' },
}

export function whatsappTemplateCatalog(): CatalogEntry[] {
  const system: CatalogEntry[] = (Object.keys(WHATSAPP_TEMPLATES) as WhatsappTemplateName[]).map(name => {
    const t = WHATSAPP_TEMPLATES[name]
    return {
      name, group: 'system', category: categoryForTemplate(name), language: LANG, header: 'none',
      body: positional(t.sampleBody, t.params), samples: t.params.map(p => SYSTEM_SAMPLES[p] ?? p), buttons: [],
      paidBy: 'school', purpose: SYSTEM_PURPOSE[name],
    }
  })
  const otp: CatalogEntry = {
    name: process.env.WHATSAPP_OTP_TEMPLATE || 'wlyl_parent_otp', group: 'otp', category: 'authentication', language: process.env.WHATSAPP_OTP_LANG || 'en',
    header: 'none', body: '{{1}} is your verification code.', samples: ['482913'],
    buttons: [{ type: 'copy_code', text: 'Copy code', sample: '482913' }], paidBy: 'school',
    purpose: 'Password reset by WhatsApp code for parents, students, teachers and school staff (Meta fixes this body text; choose the "Copy code" button)',
  }
  const wlyl: CatalogEntry[] = (Object.keys(PLATFORM_TEMPLATES) as PlatformTemplate[]).map(name => {
    const t = PLATFORM_TEMPLATES[name], m = WLYL_META[name]
    return {
      name, group: 'wlyl', category: 'utility', language: LANG, header: m.header,
      body: positional(t.sampleBody, t.params), samples: t.params.map(p => WLYL_SAMPLES[p] ?? p),
      buttons: m.button ? [m.button] : [], paidBy: 'wlyl', purpose: m.purpose,
    }
  })
  const composer: CatalogEntry[] = [...TEMPLATE_LIBRARY].sort((a, b) => a.sortOrder - b.sortOrder).map(t => ({
    name: t.metaName, group: 'composer', category: t.category, language: LANG, header: t.header,
    body: t.body, samples: t.vars.map(v => v.sample), buttons: [], paidBy: 'school', purpose: `${t.title} — ${t.description}`,
  }))
  return [...wlyl, ...system, otp, ...composer]
}
