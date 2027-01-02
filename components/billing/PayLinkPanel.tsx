'use client'

import { useState } from 'react'
import { inr } from '@/lib/billingFormat'
import type { PayLinkView } from '@/lib/billingTypes'

// A bill's Cashfree pay link (#650): the link, a QR code of it to scan, and ways to pass it on. Opening the link
// goes straight to UPI on a phone; the payment marks the bill paid by itself.

const dateIN = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })

export function payLinkMessage(link: PayLinkView, billTitle: string, school?: string): string {
  return `${school ? `${school}: ` : ''}${billTitle}, ${inr(link.amount)} to pay to We Learn You Learn.\nPay by UPI here: ${link.url}\nThe link works until ${dateIN(link.expiresAt)}.`
}

export default function PayLinkPanel({ link, billTitle, school, showPay = false, testid = 'pay-link', note = 'The bill is marked paid as soon as Cashfree confirms the payment.' }: {
  link: PayLinkView; billTitle: string; school?: string; showPay?: boolean; testid?: string
  // What happens once it is paid. WhatsApp credits (#696) say the credits are added instead.
  note?: string
}) {
  const [copied, setCopied] = useState(false)
  const text = payLinkMessage(link, billTitle, school)
  const wa = `https://wa.me/${link.phone ? `91${link.phone}` : ''}?text=${encodeURIComponent(text)}`
  const mail = link.email ? `mailto:${link.email}?subject=${encodeURIComponent(`${billTitle}: pay by UPI`)}&body=${encodeURIComponent(text)}` : null
  const btn = 'px-3 py-1.5 rounded-lg text-xs border border-gray-300 text-gray-700 hover:bg-gray-50 bg-white'

  async function copy() {
    try { await navigator.clipboard.writeText(link.url); setCopied(true); setTimeout(() => setCopied(false), 2000) }
    catch (e) { console.error('[pay-link] copy', e) }
  }

  return (
    <div className="rounded-lg border border-gray-200 p-3 space-y-3" data-testid={testid}>
      <div className="flex items-start gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL made on the server */}
        <img src={link.qr} alt={`QR code to pay ${inr(link.amount)}`} width={140} height={140} className="rounded border border-gray-100" data-testid={`${testid}-qr`} />
        <div className="text-xs text-gray-600 space-y-1 min-w-0">
          <p className="text-sm font-semibold text-gray-900">{inr(link.amount)} by UPI</p>
          <p>Scan with any UPI app, or open the link. Works until {dateIN(link.expiresAt)}.</p>
          <p>{note}</p>
          <p className="break-all text-gray-500" data-testid={`${testid}-url`}>{link.url}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {showPay && <a href={link.url} target="_blank" rel="noopener noreferrer" data-testid={`${testid}-open`} className="px-3 py-1.5 rounded-lg text-xs bg-primary text-white hover:bg-primary-strong">Pay {inr(link.amount)} now</a>}
        <button type="button" onClick={copy} data-testid={`${testid}-copy`} className={btn}>{copied ? 'Copied' : 'Copy link'}</button>
        {!showPay && <a href={wa} target="_blank" rel="noopener noreferrer" data-testid={`${testid}-whatsapp`} className={btn}>WhatsApp{link.phone ? ` ${link.phone}` : ''}</a>}
        {!showPay && mail && <a href={mail} data-testid={`${testid}-email`} className={btn}>Email {link.email}</a>}
        <a href={link.qr} download={`pay-${billTitle.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`} data-testid={`${testid}-download`} className={btn}>Download QR</a>
      </div>
    </div>
  )
}
