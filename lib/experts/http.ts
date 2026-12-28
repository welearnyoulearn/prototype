// Experts (#666): shared bits for the API routes.
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { AdminError } from './admin'
import { CashfreeError } from './cashfree'
import { ExpertError } from './expert'
import { FamilyError } from './family'
import { PaymentSetupError } from './payments'

export const appUrl = () => (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '')
export const noStore = { 'Cache-Control': 'no-store' }
export const idParam = z.coerce.number().int().positive()

/** Known errors become their message and status; anything else is logged and hidden. */
export function fail(where: string, err: unknown) {
  if (err instanceof FamilyError || err instanceof ExpertError || err instanceof AdminError) {
    return NextResponse.json({ error: err.message }, { status: err.status })
  }
  if (err instanceof PaymentSetupError) return NextResponse.json({ error: err.message }, { status: 400 })
  if (err instanceof CashfreeError) {
    console.error(`[${where}] cashfree`, err.status, err.message)
    return NextResponse.json({ error: 'The payment page could not be made just now. Please try again in a few minutes.' }, { status: 502 })
  }
  console.error(`[${where}]`, err)
  return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
}

export const paymentsOff = () =>
  NextResponse.json({ error: 'Online payments are not set up yet. Please try again later.' }, { status: 503 })

export const zodError = (e: z.ZodError) => NextResponse.json({ error: e.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
