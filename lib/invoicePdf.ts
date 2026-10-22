// A WLYL tax invoice (or payment request) as a PDF — sent on WhatsApp after payment and downloadable from
// the bill. Built on the server with jsPDF's standard fonts, which have no ₹ glyph, so amounts read "Rs.".
// GST is one 18% line, as on the email bill (CGST/SGST vs IGST split: see DOCS/KNOWN_ISSUES.md).
import { jsPDF } from 'jspdf'
import type { Bill } from './billingTypes'

const rs = (n: number) => 'Rs. ' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

export function invoicePdf(bill: Bill, school: { name: string; address: string | null; city: string | null }): Buffer {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  const W = doc.internal.pageSize.getWidth()
  const L = 48, R = W - 48
  let y = 64
  const text = (s: string, x: number, opts?: { bold?: boolean; size?: number; align?: 'left' | 'right'; color?: number }) => {
    doc.setFont('helvetica', opts?.bold ? 'bold' : 'normal')
    doc.setFontSize(opts?.size ?? 10)
    doc.setTextColor(opts?.color ?? 32)
    doc.text(s, x, y, { align: opts?.align ?? 'left' })
  }

  const issued = !bill.isRequest
  text(process.env.BILLING_LEGAL_NAME || 'WeLearnYouLearn', L, { bold: true, size: 14 })
  text(issued ? 'TAX INVOICE' : 'PAYMENT REQUEST', R, { bold: true, size: 14, align: 'right' })
  y += 16
  for (const line of [process.env.BILLING_ADDRESS, process.env.BILLING_GSTIN && `GSTIN ${process.env.BILLING_GSTIN}`, process.env.BILLING_SAC && `SAC ${process.env.BILLING_SAC}`].filter((v): v is string => !!v)) {
    text(line, L, { size: 9, color: 90 }); y += 12
  }
  y = Math.max(y, 96)
  text(`${issued ? 'Invoice' : 'Request'} no. ${bill.number ?? '-'}`, R, { align: 'right' })
  y += 14; text(`Date ${day(bill.billDate)}`, R, { align: 'right' })
  if (!issued) { y += 14; text(`Pay by ${day(bill.dueDate)}`, R, { align: 'right' }) }

  y += 30
  text('Bill to', L, { bold: true, size: 9, color: 90 })
  y += 14; text(school.name, L, { bold: true })
  for (const line of [school.address, school.city].filter((v): v is string => !!v)) { y += 13; text(line, L, { size: 9 }) }

  y += 30
  doc.setDrawColor(200); doc.line(L, y - 12, R, y - 12)
  text('Description', L, { bold: true, size: 9 }); text('Amount', R, { bold: true, size: 9, align: 'right' })
  y += 6; doc.line(L, y, R, y); y += 16
  for (const l of bill.lines) {
    const desc = doc.splitTextToSize(l.description, R - L - 110) as string[]
    desc.forEach((d, i) => { text(d, L); if (i === 0) text(rs(l.amount), R, { align: 'right' }); y += 13 })
    y += 4
  }
  doc.line(L, y, R, y); y += 16
  const row = (label: string, value: string, bold = false) => { text(label, R - 160, { bold }); text(value, R, { bold, align: 'right' }); y += 15 }
  row('Subtotal', rs(bill.subtotal))
  row('GST 18%', rs(bill.gst))
  row('Total', rs(bill.total), true)
  if (bill.paid > 0) row('Received', rs(bill.paid))
  const left = Math.round((bill.total - bill.paid) * 100) / 100
  if (left > 0) row('To pay', rs(left), true)

  y += 18
  for (const p of bill.payments) {
    text(`Paid ${rs(p.amount)} on ${day(p.paidOn)}${p.reference ? ` - ${p.reference}` : ''}`, L, { size: 9, color: 70 }); y += 12
  }
  y += 10
  text(issued ? 'Thank you for your payment.' : 'This is a payment request, not a tax invoice. The tax invoice is issued when it is paid.', L, { size: 9, color: 90 })
  if (!process.env.BILLING_GSTIN) { y += 12; text('GST registration details pending.', L, { size: 9, color: 150 }) }
  return Buffer.from(doc.output('arraybuffer'))
}
