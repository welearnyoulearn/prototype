import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { v2 as cloudinary } from 'cloudinary'
import { requireFeeAccess } from '@/lib/auth'
import { EXPENSE_BILL_LINK_SECONDS, parseBillUrl } from '@/lib/expenseBills'

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
})

// GET /api/expenses/attachments/[attachmentId] — open one attached bill (#614). Checks the same fee access
// as the rest of Expenses, then redirects to a Cloudinary download link that expires after 10 minutes.
// Bills uploaded before #614 are public files and are redirected to as they are.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ attachmentId: string }> }) {
  try {
    const { attachmentId } = await params
    if (!/^\d+$/.test(attachmentId)) return NextResponse.json({ error: 'Attachment not found' }, { status: 404 })
    const { rows: [row] } = await pool.query(
      `SELECT ea.file_url, e.school_id FROM expense_attachments ea
       JOIN expenses e ON e.id = ea.expense_id
       WHERE ea.id = $1 AND e.is_deleted = FALSE`,
      [attachmentId]
    )
    if (!row) return NextResponse.json({ error: 'Attachment not found' }, { status: 404 })
    if (!await requireFeeAccess(row.school_id)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const cloud = process.env.CLOUDINARY_CLOUD_NAME || ''
    const asset = parseBillUrl(String(row.file_url), cloud)
    if (!asset) return NextResponse.json({ error: 'This file cannot be opened' }, { status: 404 })
    const noStore = { 'Cache-Control': 'private, no-store' }
    if (asset.deliveryType === 'upload') return NextResponse.redirect(String(row.file_url), { status: 302, headers: noStore })

    if (!process.env.CLOUDINARY_API_SECRET) return NextResponse.json({ error: 'Cloudinary not configured' }, { status: 500 })
    const link = cloudinary.utils.private_download_url(asset.publicId, asset.format, {
      resource_type: asset.resourceType,
      type: 'authenticated',
      expires_at: Math.floor(Date.now() / 1000) + EXPENSE_BILL_LINK_SECONDS,
    })
    return NextResponse.redirect(link, { status: 302, headers: noStore })
  } catch (err: unknown) {
    console.error('[API]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}


// DELETE /api/expenses/attachments/[attachmentId] — remove one attached bill
// (the Cloudinary asset itself is left in place; only the DB link is removed,
// same trade-off this app already makes elsewhere for uploaded files)
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ attachmentId: string }> }) {
  try {
    const { attachmentId } = await params
    const { rows: [row] } = await pool.query(
      `SELECT ea.id, e.school_id FROM expense_attachments ea
       JOIN expenses e ON e.id = ea.expense_id
       WHERE ea.id = $1`,
      [attachmentId]
    )
    if (!row) return NextResponse.json({ error: 'Attachment not found' }, { status: 404 })
    if (!await requireFeeAccess(row.school_id)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    await pool.query('DELETE FROM expense_attachments WHERE id = $1', [attachmentId])
    return NextResponse.json({ message: 'Attachment removed' })
  } catch (err: unknown) {
    console.error('[API]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
