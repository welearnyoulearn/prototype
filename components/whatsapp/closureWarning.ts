// Shown before a school is deactivated or deleted: its WhatsApp money position, so the refund is never
// forgotten. Returns '' when there is nothing to settle (or the check fails — the action still asks).
export async function whatsappClosureWarning(schoolId: number): Promise<string> {
  try {
    const res = await fetch(`/api/platform/whatsapp/${schoolId}/closure`, { cache: 'no-store' })
    if (!res.ok) return ''
    const p = await res.json() as { paidCredit: number; totalRefund: number; debt: number }
    const inr = (n: number) => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    const lines: string[] = []
    if (p.paidCredit > 0) lines.push(`WhatsApp: ${inr(p.paidCredit)} of unused paid credit (refund ${inr(p.totalRefund)} incl. GST). Refund it first: WhatsApp → Schools → open this school → Close WhatsApp account.`)
    if (p.debt > 0) lines.push(`WhatsApp: the school owes ${inr(p.debt)}.`)
    if (lines.length) lines.push('From now on no WhatsApp messages are sent for this school.')
    return lines.join('\n')
  } catch {
    return ''
  }
}
