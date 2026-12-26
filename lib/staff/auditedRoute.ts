import type { NextRequest } from 'next/server'
import { getPlatformSession } from '@/lib/auth'
import { auditStaff } from './audit'
import { auditFieldsFor } from './auditPath'

// Wrap a Platform API write handler so every successful change by WLYL staff leaves one line in
// Platform Admin → Audit Log (#618). Use it only on routes that do not write their own, more detailed line.
//   async function handlePATCH(req: NextRequest, ctx: Ctx) { … }
//   export const PATCH = audited(handlePATCH)
// The audit write never changes the response; a failure is logged by auditStaff.
export function audited<H extends (req: NextRequest, ...rest: never[]) => Promise<Response>>(handler: H): H {
  const wrapped = async (req: NextRequest, ...rest: never[]): Promise<Response> => {
    const res = await handler(req, ...rest)
    if (res.status < 400 && req.method !== 'GET' && req.method !== 'HEAD') {
      const session = await getPlatformSession().catch(() => null)
      if (session) {
        const path = req.nextUrl.pathname
        const { action, entityType, entityId } = auditFieldsFor(req.method, path)
        await auditStaff(session, action, entityType, entityId ?? 0, path, { method: req.method, path, status: res.status })
      }
    }
    return res
  }
  return wrapped as H
}
