import { NextResponse } from 'next/server'
import { requireWhatsappAdmin } from '@/lib/whatsappAuth'
import { listTemplates } from '@/lib/whatsappCampaigns'

// GET /api/whatsapp/templates — the message templates this school can send now (approved by Meta),
// with the price per message. Platform-only details (Meta names, review status) are left out.
export async function GET() {
  const auth = await requireWhatsappAdmin()
  if ('error' in auth) return auth.error
  try {
    const list = (await listTemplates()).filter(t => t.status === 'approved')
    return NextResponse.json(list.map(t => ({
      key: t.key, title: t.title, description: t.description, header: t.header, body: t.body, price: t.price, vars: t.vars,
    })))
  } catch (err) {
    console.error('[API] whatsapp/templates', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
