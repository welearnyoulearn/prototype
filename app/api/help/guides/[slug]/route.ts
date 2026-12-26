import { NextResponse } from 'next/server'
import { loadGuide } from '@/lib/help/load'

// GET /api/help/guides/:slug — one published guide with its steps. Public. Each read counts one view.
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const guide = await loadGuide((await params).slug)
    if (!guide) return NextResponse.json({ error: 'Guide not found' }, { status: 404 })
    return NextResponse.json({ guide })
  } catch (err) {
    console.error('[help/guides/:slug]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
