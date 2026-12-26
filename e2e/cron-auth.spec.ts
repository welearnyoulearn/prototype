import { test, expect } from '@playwright/test'

// #603 — every scheduled job and the restore endpoint refuse a call without the right secret,
// whether or not the secret is configured on the server. Nothing here runs a job.
const jobs = [
  '/api/cron/backup', '/api/cron/billing', '/api/cron/birthday-sweep', '/api/cron/daily-quiz',
  '/api/cron/exam-reminders', '/api/cron/exam-status-sweep', '/api/cron/fee-year-end-reminders',
  '/api/cron/newspaper?run=build', '/api/cron/notification-retention', '/api/cron/plan-expiry',
  '/api/cron/push-dispatch', '/api/cron/quiz-bank', '/api/cron/syllabus-coverage-snapshot',
  '/api/cron/teacher-chat?run=summary', '/api/cron/usage-digest', '/api/cron/weekly-test',
]

test.describe('Scheduled jobs refuse callers without the cron secret', () => {
  for (const path of jobs) {
    test(`GET ${path} with no header`, async ({ request }) => {
      const res = await request.get(path)
      expect([401, 503], `${path} → ${res.status()}`).toContain(res.status())
    })
    test(`GET ${path} with a wrong secret`, async ({ request }) => {
      const res = await request.get(path, { headers: { Authorization: 'Bearer not-the-secret' } })
      expect([401, 503], `${path} → ${res.status()}`).toContain(res.status())
    })
  }

  test('log cleanup refuses without the secret', async ({ request }) => {
    expect((await request.get('/api/internal/log-cleanup')).status()).toBe(403)
    expect((await request.post('/api/internal/log-cleanup', { headers: { 'x-cron-secret': 'nope' } })).status()).toBe(403)
  })
})

test.describe('Restore', () => {
  test('refuses without the restore secret', async ({ request }) => {
    const res = await request.post('/api/restore', { data: { dryRun: true } })
    expect([401, 503]).toContain(res.status())
  })

  test('reads only backup files', async ({ request }) => {
    const secret = process.env.RESTORE_SECRET || process.env.CRON_SECRET
    test.skip(!secret, 'Set RESTORE_SECRET or CRON_SECRET to check the key rule')
    const res = await request.post('/api/restore', {
      headers: { Authorization: `Bearer ${secret}` },
      data: { key: 'db/latest.json', dryRun: true },
    })
    // 400 for a key that isn't a backup file; 503 if R2 isn't configured on this server.
    expect([400, 503]).toContain(res.status())
  })
})
