// GET/POST /api/cron/weekly-test
// Weekly Test job. Every run does whatever is due, so a late or repeated run is safe (the ?run= names are only labels):
//   Sunday 6:05 AM IST                      makes every class's 30 questions
//   Sunday to Tuesday 7:01 AM, 4:01, 8:01 PM  "the test is open" (the first one), then reminders to those not finished
//   Tuesday 9:05 PM                         marks attempts left unfinished
//   Thursday 7:01 AM                        "results are out"
// The deadline and the results time do not depend on it: the API checks the clock on every request.
// Protected: requires Authorization: Bearer <CRON_SECRET> header.
import { NextRequest, NextResponse, after } from 'next/server'
import { drainPendingPushes } from '@/lib/push'
import { runWeeklyTestCron } from '@/lib/weeklyTest/service'

export const maxDuration = 300

async function run(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    console.error('[cron/weekly-test] CRON_SECRET is not configured')
    return NextResponse.json({ error: 'Cron is not configured' }, { status: 503 })
  }
  if (req.headers.get('authorization') !== `Bearer ${cronSecret}`) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const summary = await runWeeklyTestCron()
    after(() => drainPendingPushes())
    return NextResponse.json({ success: true, ...summary })
  } catch (err) {
    console.error('[cron/weekly-test]', err)
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
  }
}

export async function GET(req: NextRequest) { return run(req) }
export async function POST(req: NextRequest) { return run(req) }
