'use client'

// WhatsApp credits (#696): the form for one message layout (template). WLYL's platform team uses it for the library;
// a school uses it to ask for a layout of its own. Each blank is written {{1}}, {{2}} … in the message and gets a
// label, an example (Meta needs one to approve it) and where its value comes from when the school sends.
import { Plus, Trash2 } from 'lucide-react'
import {
  TEMPLATE_KINDS, VARIABLE_FILLS, bodyVariables, renderBody, templateProblem,
  type TemplateCategory, type TemplateKind, type TemplateVariable, type VariableFill,
} from '@/lib/whatsappCredits/rules'

export type TemplateDraft = {
  label: string; kind: TemplateKind; category: TemplateCategory; language: string
  header: string; body: string; footer: string; variables: TemplateVariable[]
}

export const EMPTY_TEMPLATE: TemplateDraft = {
  label: '', kind: 'notice', category: 'UTILITY', language: 'en', header: '', body: '', footer: '', variables: [],
}

export const KIND_LABEL: Record<TemplateKind, string> = {
  holiday: 'Holiday', fee: 'Fees', exam: 'Exams', event: 'Event', notice: 'Notice', other: 'Other',
}

export const FILL_LABEL: Record<VariableFill, string> = {
  typed: 'Typed when sending',
  student_name: "Student's name",
  parent_name: "Parent's name",
  class_name: "Student's class",
  school_name: 'School name',
  recipient_name: "Recipient's name",
}

// What the API takes: empty heading and footer become null.
export function templateBody(d: TemplateDraft) {
  return {
    label: d.label.trim(), kind: d.kind, category: d.category, language: d.language.trim() || 'en',
    header: d.header.trim() || null, body: d.body.trim(), footer: d.footer.trim() || null,
    variables: d.variables.map(v => ({ label: v.label.trim(), example: v.example.trim(), fill: v.fill })),
  }
}

export function draftProblem(d: TemplateDraft): string | null {
  if (d.label.trim().length < 2) return 'Give the template a name.'
  return templateProblem({ body: d.body, header: d.header || null, footer: d.footer || null, variables: d.variables })
}

const input = 'w-full rounded-md border border-gray-300 px-3 py-2 text-sm'

export default function TemplateEditor({ value, onChange, allowMarketing = true, testid = 'wa-template' }: {
  value: TemplateDraft; onChange: (d: TemplateDraft) => void; allowMarketing?: boolean; testid?: string
}) {
  const set = (patch: Partial<TemplateDraft>) => onChange({ ...value, ...patch })

  // Keeps one variable row for each {{n}}, so the rows always match the message.
  function setBody(body: string) {
    const n = Math.max(0, ...bodyVariables(body))
    const variables = Array.from({ length: n }, (_, i) => value.variables[i] ?? { label: `Blank ${i + 1}`, example: '', fill: 'typed' as VariableFill })
    set({ body, variables })
  }
  function addBlank() {
    const n = value.variables.length + 1
    setBody(`${value.body}${value.body && !value.body.endsWith(' ') ? ' ' : ''}{{${n}}}`)
  }
  function setVar(i: number, patch: Partial<TemplateVariable>) {
    set({ variables: value.variables.map((v, j) => j === i ? { ...v, ...patch } : v) })
  }
  function removeLast() {
    const n = value.variables.length
    set({ body: value.body.replace(new RegExp(`\\s*\\{\\{${n}\\}\\}`, 'g'), ''), variables: value.variables.slice(0, -1) })
  }

  const problem = value.body.trim() ? draftProblem(value) : null
  const preview = renderBody(value.body, value.variables.map(v => v.example || `[${v.label}]`))

  return (
    <div className="space-y-3" data-testid={testid}>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm sm:col-span-3">
          <span className="text-gray-700">Name</span>
          <input value={value.label} onChange={e => set({ label: e.target.value })} maxLength={100} placeholder="Holiday notice" className={input} data-testid={`${testid}-label`} />
        </label>
        <label className="text-sm">
          <span className="text-gray-700">Kind</span>
          <select value={value.kind} onChange={e => set({ kind: e.target.value as TemplateKind })} className={input} data-testid={`${testid}-kind`}>
            {TEMPLATE_KINDS.map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
        </label>
        <label className="text-sm">
          <span className="text-gray-700">Type</span>
          <select value={value.category} onChange={e => set({ category: e.target.value as TemplateCategory })} className={input} data-testid={`${testid}-category`}>
            <option value="UTILITY">Information (cheaper)</option>
            {(allowMarketing || value.category === 'MARKETING') && <option value="MARKETING">Promotional</option>}
          </select>
        </label>
        <label className="text-sm">
          <span className="text-gray-700">Language code</span>
          <input value={value.language} onChange={e => set({ language: e.target.value })} maxLength={5} placeholder="en" className={input} data-testid={`${testid}-language`} />
        </label>
      </div>
      <p className="text-xs text-gray-500">
        Information messages (holidays, fees, exams, meetings) cost less. Meta may move a message that reads like an offer or an invitation to Promotional, which costs more.
      </p>
      <label className="text-sm block">
        <span className="text-gray-700">Heading (optional, no blanks)</span>
        <input value={value.header} onChange={e => set({ header: e.target.value })} maxLength={60} className={input} data-testid={`${testid}-header`} />
      </label>
      <label className="text-sm block">
        <span className="text-gray-700">Message</span>
        <textarea value={value.body} onChange={e => setBody(e.target.value)} maxLength={1024} rows={5} placeholder="Dear parent, the school will be closed on {{1}} for {{2}}."
          className={input} data-testid={`${testid}-body`} />
      </label>
      <div className="flex items-center gap-2 text-xs text-gray-500">
        <span>{value.body.length}/1024. Use *bold* and _italics_ as in WhatsApp.</span>
        <button type="button" onClick={addBlank} className="ml-auto inline-flex items-center gap-1 rounded-md border border-gray-300 px-2 py-1 text-gray-700 hover:bg-gray-50" data-testid={`${testid}-add-blank`}>
          <Plus className="w-3 h-3" aria-hidden="true" /> Add a blank
        </button>
      </div>
      {value.variables.length > 0 && (
        <div className="space-y-2" data-testid={`${testid}-blanks`}>
          {value.variables.map((v, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[3rem_1fr_1fr_1fr] items-center">
              <span className="text-xs font-mono text-gray-500">{`{{${i + 1}}}`}</span>
              <input value={v.label} onChange={e => setVar(i, { label: e.target.value })} maxLength={60} placeholder="What goes here" aria-label={`Blank ${i + 1} label`} className={input} data-testid={`${testid}-blank-${i + 1}-label`} />
              <input value={v.example} onChange={e => setVar(i, { example: e.target.value })} maxLength={200} placeholder="Example for Meta" aria-label={`Blank ${i + 1} example`} className={input} data-testid={`${testid}-blank-${i + 1}-example`} />
              <select value={v.fill} onChange={e => setVar(i, { fill: e.target.value as VariableFill })} aria-label={`Blank ${i + 1} value`} className={input} data-testid={`${testid}-blank-${i + 1}-fill`}>
                {VARIABLE_FILLS.map(f => <option key={f} value={f}>{FILL_LABEL[f]}</option>)}
              </select>
            </div>
          ))}
          <button type="button" onClick={removeLast} className="inline-flex items-center gap-1 text-xs text-gray-600 hover:text-red-600" data-testid={`${testid}-remove-blank`}>
            <Trash2 className="w-3 h-3" aria-hidden="true" /> Remove the last blank
          </button>
        </div>
      )}
      <label className="text-sm block">
        <span className="text-gray-700">Footer (optional, no blanks)</span>
        <input value={value.footer} onChange={e => set({ footer: e.target.value })} maxLength={60} className={input} data-testid={`${testid}-footer`} />
      </label>
      {value.body.trim() && (
        <div className="rounded-lg bg-[#e7fbe6] p-3 text-sm text-gray-900 whitespace-pre-wrap" data-testid={`${testid}-preview`}>
          {value.header && <p className="font-semibold">{value.header}</p>}
          <p>{preview}</p>
          {value.footer && <p className="text-xs text-gray-500 mt-1">{value.footer}</p>}
        </div>
      )}
      {problem && <p className="text-xs text-red-600" role="alert" data-testid={`${testid}-problem`}>{problem}</p>}
    </div>
  )
}
