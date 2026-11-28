import { NextRequest, NextResponse } from 'next/server'
import type { PoolClient } from 'pg'
import { z } from 'zod'
import pool, { ensureDB } from '@/lib/db'
import { requireFeeAccess } from '@/lib/auth'
import { isCalendarDate, todayIST } from '@/lib/istDate'
import { DAY_CLOSED, lockFeeDay } from '@/lib/feeDayLock'

// GET /api/fees/day-close?school_id=X&date=YYYY-MM-DD
// Returns collection summary for a date (or today if no date)
export async function GET(req: NextRequest) {
  const p         = req.nextUrl.searchParams
  const school_id = p.get('school_id')
  const date      = p.get('date') || todayIST()

  if (!school_id) return NextResponse.json({ error: 'school_id required' }, { status: 400 })
  if (!await requireFeeAccess(school_id)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  try {
    await ensureDB()
    const client = await pool.connect()
    try {
      // Every read uses one snapshot even if collections change between queries.
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')

      // Today's payment breakdown by mode
      const { rows: byMode } = await client.query(
        `SELECT payment_mode,
                COUNT(DISTINCT receipt_number) AS count,
                SUM(amount) AS total
         FROM fee_payments
         WHERE school_id = $1
           AND paid_date = $2
           AND payment_status = 'completed'
         GROUP BY payment_mode`,
        [school_id, date]
      )

      // Receipt range today
      const { rows: [receipts] } = await client.query(
        `SELECT MIN(receipt_number) AS first_receipt,
                MAX(receipt_number) AS last_receipt,
                COUNT(DISTINCT receipt_number) AS count,
                SUM(amount) AS total
         FROM fee_payments
         WHERE school_id = $1 AND paid_date = $2 AND payment_status = 'completed'`,
        [school_id, date]
      )

      // Recent payments today (for review)
      const { rows: todayPayments } = await client.query(
        `SELECT fp.*, s.name AS student_name, s.grade, s.section,
                fc.name AS fee_head_name, l.period_label
         FROM fee_payments fp
         JOIN students s ON s.id = fp.student_id
         JOIN student_fee_ledger l ON l.id = fp.ledger_id
         JOIN fee_categories fc ON fc.id = l.fee_category_id
         WHERE fp.school_id = $1 AND fp.paid_date = $2 AND fp.payment_status = 'completed'
         ORDER BY fp.created_at DESC`,
        [school_id, date]
      )

      // The saved record, if the day was ever closed, and everything that happened to it
      const { rows: [existing] } = await client.query(
        `SELECT * FROM fee_day_close WHERE school_id = $1 AND close_date = $2`,
        [school_id, date]
      )
      const { rows: history } = await client.query(
        `SELECT id, action, done_by, reason, record, created_at FROM fee_day_close_history
         WHERE school_id = $1 AND close_date = $2 ORDER BY id`,
        [school_id, date]
      )

      const modeMap: Record<string, { count: number; total: number }> = {}
      byMode.forEach((r: { payment_mode: string; count: string; total: string }) => {
        modeMap[r.payment_mode] = { count: parseInt(r.count), total: parseFloat(r.total) }
      })

      await client.query('COMMIT')
      return NextResponse.json({
        date,
        by_mode: modeMap,
        receipts: {
          first: receipts?.first_receipt || null,
          last: receipts?.last_receipt || null,
          count: parseInt(receipts?.count || '0'),
          total: parseFloat(receipts?.total || '0'),
        },
        payments: todayPayments,
        already_closed: !!existing && !existing.is_reopened,
        close_record: existing || null,
        history,
      })
    } catch (e) {
      await client.query('ROLLBACK')
      throw e
    } finally { client.release() }
  } catch (e) { console.error(e); return NextResponse.json({ error: 'Failed' }, { status: 500 }) }
}

// POST /api/fees/day-close
// Body: { school_id, date, actual_cash?, notes? }                 close the day
//       { school_id, date, action: 'reopen', reason }             reopen a closed day
// A closed day is locked (409 DAY_CLOSED) until reopened; every close and reopen is kept in the history.
const DaySchema = z.object({
  school_id: z.coerce.number().int().positive(),
  date: z.string().refine(isCalendarDate, 'date must be a real date (YYYY-MM-DD)'),
})
const CloseSchema = DaySchema.extend({
  action: z.literal('close').optional(),
  actual_cash: z.preprocess(
    v => (v === '' || v === null ? undefined : typeof v === 'string' ? Number(v) : v),
    z.number({ error: 'actual_cash must be a number' }).min(0, 'actual_cash cannot be negative').max(99999999).optional(),
  ),
  notes: z.string().max(1000).nullish(),
})
const ReopenSchema = DaySchema.extend({
  action: z.literal('reopen'),
  reason: z.string({ error: 'Give a reason for reopening the day' }).trim().min(1, 'Give a reason for reopening the day').max(500),
})

export async function POST(req: NextRequest) {
  try {
    await ensureDB()
    const body = await req.json().catch(() => null)
    const access = await requireFeeAccess(body?.school_id)
    if (!access) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const parsed = (body?.action === 'reopen' ? ReopenSchema : CloseSchema).safeParse(body)
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 })
    const input = parsed.data
    if (input.date > todayIST() || input.date < '2000-01-01') {
      return NextResponse.json({ error: 'Only today or a past day can be closed' }, { status: 400 })
    }

    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      // Payments for this day wait here, so the saved totals match what is locked.
      await lockFeeDay(client, input.school_id, input.date)
      const result = input.action === 'reopen'
        ? await reopenDay(client, input.school_id, input.date, access.actor, input.reason)
        : await closeDay(client, input.school_id, input.date, access.actor, input.actual_cash ?? null, input.notes ?? null)
      if ('refusal' in result) {
        await client.query('ROLLBACK')
        return NextResponse.json(result.refusal, { status: 409 })
      }
      await client.query(
        `INSERT INTO fee_day_close_history (school_id, close_date, action, done_by, reason, record)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [input.school_id, input.date, input.action === 'reopen' ? 'reopened' : 'closed', access.actor,
         input.action === 'reopen' ? input.reason : null, JSON.stringify(result.record)])
      await client.query('COMMIT')
      return NextResponse.json({ success: true, record: result.record })
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {})
      throw e
    } finally { client.release() }
  } catch (e) { console.error(e); return NextResponse.json({ error: 'Failed to update day close' }, { status: 500 }) }
}

type DayResult = { record: Record<string, unknown> } | { refusal: { error: string; code?: string } }

async function reopenDay(client: PoolClient, schoolId: number, date: string, actor: string, reason: string): Promise<DayResult> {
  const { rows: [record] } = await client.query(
    `UPDATE fee_day_close SET is_reopened = TRUE, reopened_by = $3, reopened_at = NOW(), reopen_reason = $4
     WHERE school_id = $1 AND close_date = $2 AND is_reopened = FALSE RETURNING *, close_date::text AS close_date`,
    [schoolId, date, actor, reason])
  return record ? { record } : { refusal: { error: 'This day is not closed' } }
}

async function closeDay(client: PoolClient, schoolId: number, date: string, actor: string, actualCash: number | null, notes: string | null): Promise<DayResult> {
  const { rows: [locked] } = await client.query(
    `SELECT 1 FROM fee_day_close WHERE school_id = $1 AND close_date = $2 AND is_reopened = FALSE`, [schoolId, date])
  if (locked) return { refusal: { error: 'This day is already closed. Reopen it to change the record.', code: DAY_CLOSED } }

  // Totals and receipt range in one statement, so they describe the same set of payments.
  const { rows: byMode } = await client.query<{ payment_mode: string; total: string; first_receipt: string; last_receipt: string; cnt: string }>(
    `WITH day_payments AS (
       SELECT payment_mode, amount, receipt_number
       FROM fee_payments
       WHERE school_id = $1 AND paid_date = $2 AND payment_status = 'completed'
     )
     SELECT payment_mode, SUM(amount) AS total,
            (SELECT MIN(receipt_number) FROM day_payments) AS first_receipt,
            (SELECT MAX(receipt_number) FROM day_payments) AS last_receipt,
            (SELECT COUNT(DISTINCT receipt_number) FROM day_payments) AS cnt
     FROM day_payments
     GROUP BY payment_mode`,
    [schoolId, date]
  )
  const total = (mode: string) => parseFloat(byMode.find(r => r.payment_mode === mode)?.total ?? '0')
  const systemCash = total('cash')
  // The receipt range is the same on every grouped row; there is none on a day without payments.
  const receipts = byMode[0]

  const { rows: [record] } = await client.query(
    `INSERT INTO fee_day_close
       (school_id, close_date, total_cash, total_cheque, total_upi, total_online, total_dd,
        system_cash, actual_cash, difference, receipt_from, receipt_to, txn_count,
        submitted_by, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
     ON CONFLICT (school_id, close_date)
     DO UPDATE SET
       total_cash=$3, total_cheque=$4, total_upi=$5, total_online=$6, total_dd=$7,
       system_cash=$8, actual_cash=$9, difference=$10,
       receipt_from=$11, receipt_to=$12, txn_count=$13,
       submitted_by=$14, notes=$15, submitted_at=NOW(),
       is_reopened=FALSE, reopened_by=NULL, reopened_at=NULL, reopen_reason=NULL
     RETURNING *, close_date::text AS close_date`,
    [schoolId, date,
     systemCash, total('cheque'), total('upi'), total('online'), total('dd'),
     systemCash, actualCash, actualCash === null ? null : actualCash - systemCash,
     receipts?.first_receipt ?? null, receipts?.last_receipt ?? null, parseInt(receipts?.cnt ?? '0'),
     actor, notes]
  )
  return { record }
}
