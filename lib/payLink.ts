import { randomBytes } from 'crypto'

// The secret pay link of a WLYL bill: /pay/<token>. Anyone holding it can pay that one bill (it carries
// no login and shows nothing but the bill), so it is long and random. DOCS/PAYMENTS-WORKFLOW.md §2.
export const newPayToken = () => randomBytes(24).toString('base64url')
export const isPayToken = (t: string) => /^[A-Za-z0-9_-]{32}$/.test(t)
export const payUrl = (token: string) => `${(process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '')}/pay/${token}`
// The bill's PDF (tax invoice once issued, else the payment request). Public with the same secret, so
// WhatsApp can fetch it as the message's document.
export const invoiceUrl = (token: string) => `${(process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '')}/api/pay/${token}/invoice`
