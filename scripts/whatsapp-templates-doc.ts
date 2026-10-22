// Writes DOCS/WHATSAPP-TEMPLATES.md — every WhatsApp template WLYL sends, ready to create in WhatsApp Manager —
// from lib/whatsappTemplateCatalog.ts. Run after changing any template text:
//   npx tsx scripts/whatsapp-templates-doc.ts
import fs from 'node:fs'
import path from 'node:path'
import { whatsappTemplateCatalog, type CatalogEntry } from '../lib/whatsappTemplateCatalog'

const GROUPS: { key: CatalogEntry['group']; title: string; note: string }[] = [
  { key: 'wlyl', title: 'WLYL ↔ school (onboarding, payment, invoice)', note: 'Sent by WLYL to the school’s admin / accountant. Paid by WLYL — never from the school’s credit.' },
  { key: 'system', title: 'Accounts and passwords (system)', note: 'Sent when the school adds or changes accounts. Always sent (even with no credit); charged to the school’s credit.' },
  { key: 'otp', title: 'One-time codes (authentication)', note: 'Password reset for parents, students, teachers and school staff. Charged to the school’s credit at the authentication rate; not sent when the school’s WhatsApp is off.' },
  { key: 'composer', title: 'Notices schools send (composer)', note: 'Picked by the school in WhatsApp → Send. Charged to the school’s credit. Can also be submitted from Platform Admin → WhatsApp → Message templates.' },
]

const list = whatsappTemplateCatalog()
const out: string[] = [
  '# WhatsApp templates — the complete set',
  '',
  '> Generated from `lib/whatsappTemplateCatalog.ts` by `npx tsx scripts/whatsapp-templates-doc.ts`. Do not edit by hand — change the template in the code and run the script again.',
  '',
  `All ${list.length} templates WLYL sends, from one WhatsApp Business number. For each, create it in **WhatsApp Manager → Message templates** exactly as below:`,
  '- the **name** and **category** given;',
  '- the **language** given;',
  '- **variables** as numbers (`{{1}}`, `{{2}}`…), in this order;',
  '- the sample values for Meta’s review;',
  '- the buttons listed.',
  '',
  'A template is not sent until Meta approves it. WLYL’s own messages also go by email.',
  '',
  '| Group | Templates |',
  '|---|---|',
  ...GROUPS.map(g => `| ${g.title} | ${list.filter(t => t.group === g.key).map(t => '`' + t.name + '`').join(', ')} |`),
  '',
]
for (const g of GROUPS) {
  out.push(`## ${g.title}`, '', g.note, '')
  for (const t of list.filter(x => x.group === g.key)) {
    out.push(`### \`${t.name}\``, '')
    out.push(`- **Used for:** ${t.purpose}`)
    out.push(`- **Category:** ${t.category[0].toUpperCase() + t.category.slice(1)}`)
    out.push(`- **Language:** \`${t.language}\``)
    out.push(`- **Header:** ${t.header === 'none' ? 'None' : t.header === 'document' ? 'Document (PDF), sent with each message' : 'Image, sent with each message'}`)
    out.push(`- **Paid by:** ${t.paidBy === 'wlyl' ? 'WLYL' : 'the school (its WhatsApp credit)'}`)
    out.push('', '**Body**', '', '```', t.body, '```', '')
    if (t.samples.length) out.push('**Samples:**', '', ...t.samples.map((s, i) => `- \`{{${i + 1}}}\` = ${s}`), '')
    if (t.buttons.length) {
      out.push('**Buttons:**', '')
      for (const b of t.buttons) {
        out.push(b.type === 'url'
          ? `- Visit website, "${b.text}", dynamic URL \`${b.url}\` (sample: \`${b.sample}\`)`
          : `- Copy code, "${b.text}" (sample: \`${b.sample}\`)`)
      }
      out.push('')
    }
  }
}
out.push('## How to submit', '')
out.push('1. Open WhatsApp Manager and go to Message templates. Click **Create template**.')
out.push('2. Choose the **category** and the **language** given above, and enter the **name** exactly.')
out.push('3. Add the header, if any. Paste the **body**, and enter the sample values in the same order.')
out.push('4. Add the buttons. For a dynamic URL, enter `https://<your domain>/{{1}}` (the code sends the rest of the path).')
out.push('5. Submit it. Approval usually takes minutes to a day. The composer templates also show their status in Platform Admin → WhatsApp → Message templates.')
out.push('')
fs.writeFileSync(path.join(process.cwd(), 'DOCS', 'WHATSAPP-TEMPLATES.md'), out.join('\n'))
console.log(`DOCS/WHATSAPP-TEMPLATES.md: ${list.length} templates`)
