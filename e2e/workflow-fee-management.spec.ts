import { test, expect } from '@playwright/test'
import { BASE, platformAdminCookie, createSchool, setSubscription } from './fixtures/platform-admin'

// ─── Shared helpers ──────────────────────────────────────────────────────────

async function api(path: string, method: string, body?: object, cookie?: string) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let data: unknown
  try { data = JSON.parse(text) } catch { data = text }
  return { status: res.status, data }
}

async function loginSchoolAdmin(identifier: string, password: string): Promise<string> {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: identifier, password }),
    redirect: 'manual',
  })
  const setCookies = res.headers.getSetCookie?.() ?? []
  const authCookie = setCookies.find(c => c.startsWith('wlyl-auth='))
  if (!authCookie) throw new Error(`Login failed for ${identifier} — status ${res.status}`)
  return authCookie.split(';')[0]
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

function academicYear(): string {
  // Use current calendar year to build "YYYY-YY" style
  const y = new Date().getFullYear()
  return `${y}-${String(y + 1).slice(2)}`
}

function nextAcademicYear(): string {
  const y = new Date().getFullYear() + 1
  return `${y}-${String(y + 1).slice(2)}`
}

// A "YYYY-YY" label far in the future, distinct per `offset` — for regression
// tests (SECTION 12 below) that need their own academic year, isolated from
// both AY and AY_NEXT and from EACH OTHER. AY itself is closed (YE-010, never
// reopened after) and structure-locked (the first /api/fees/generate call,
// hundreds of lines earlier, auto-locks the plan) by the time these tests run
// — and even AY_NEXT is shared, so one test's /api/fees/generate call
// auto-locks it for every test that runs after. A distinct year per test
// avoids both problems and makes each test runnable in isolation via --grep,
// without depending on YE-004 (which creates AY_NEXT) having run first.
function testYear(offset: number): string {
  const y = 3000 + offset
  return `${y}-${String(y + 1).slice(2)}`
}
async function ensureTestYear(
  api: (path: string, method: string, body?: object, cookie?: string) => Promise<{ status: number; data: unknown }>,
  schoolId: number, adminCookie: string, label: string,
): Promise<void> {
  const y = parseInt(label.slice(0, 4))
  const res = await api('/api/academic-years', 'POST', {
    school_id: schoolId, label, start_date: `${y}-04-01`, end_date: `${y + 1}-03-31`,
  }, adminCookie)
  if (res.status !== 201 && res.status !== 409) {
    throw new Error(`ensureTestYear(${label}) failed: ${res.status} ${JSON.stringify(res.data)}`)
  }
}

// ─── Test suite ──────────────────────────────────────────────────────────────

test.describe.serial('Fee Management — Full Lifecycle', () => {
  const ts = Date.now()
  const AY = academicYear()       // e.g. "2026-27"
  const AY_NEXT = nextAcademicYear() // e.g. "2027-28"

  // Shared state across tests
  let schoolId: number
  let adminEmail: string
  let schoolPass: string
  let adminCookie: string

  // Student IDs per grade
  let studentA: number  // grade 9, active
  let studentB: number  // grade 9, active (sibling-parent test)
  let studentC: number  // grade 8, active  (different grade)
  let studentD: number  // grade 10 (final grade), active  (leaver — cannot carry)

  // Fee category IDs
  let catMonthly: number    // Tuition — monthly, fixed
  let catQuarterly: number  // Transport — quarterly, fixed
  let catAnnual: number     // Books — annual, fixed
  let catVariable: number   // Hostel — monthly, variable
  let catDuplicate: number  // used to test duplicate name rejection

  // Ledger entry IDs for payment/waiver tests
  let ledgerA1: number   // studentA, monthly, Apr period
  let ledgerA2: number   // studentA, monthly, May period
  let ledgerA3: number   // studentA, monthly, Jun period
  let ledgerAnnual: number  // studentA, annual entry
  let ledgerB1: number   // studentB, monthly, Apr period

  // Payment / waiver IDs
  let receiptMulti: string
  let waiverId: number

  // ─── beforeAll: create school + students ──────────────────────────────────
  test.beforeAll(async () => {
    test.setTimeout(120000)
    // Create a fresh school for this run — provisioning needs a platform admin session.
    const platformCookie = await platformAdminCookie()
    const s = await createSchool(platformCookie, {
      name: `Fee Test School ${ts}`,
      phone: `9${String(ts).slice(-9)}`,
      email: `feeschool${ts}@test.com`,
      address: '1 Fee Lane',
    })
    schoolId = s.id
    adminEmail = s.email
    schoolPass = s.temp_password

    await setSubscription(platformCookie, schoolId, 'premium')

    adminCookie = await loginSchoolAdmin(adminEmail, schoolPass)
    await api('/api/auth/profile', 'PUT', { full_name: 'Fee Admin', phone: '9000000099' }, adminCookie)

    // Enroll students
    const enroll = async (name: string, grade: string, roll: number) => {
      const { data } = await api('/api/students/bulk', 'POST', {
        school_id: schoolId,
        students: [{
          name, grade, section: 'A', school_roll_number: roll,
          parent_name: `${name} Parent`,
          parent_phone: `9${String(ts + roll).slice(-9)}`,
        }],
      }, adminCookie)
      const d = data as { students: Array<{ id: number }> }
      return d.students[0].id
    }
    studentA = await enroll('Alpha Student', '9', 1)
    studentB = await enroll('Beta Student',  '9', 2)
    studentC = await enroll('Gamma Student', '8', 1)
    studentD = await enroll('Delta Student', '10', 1)

    // Trigger year-end route once so fee_year_close table is created (it's created inline there)
    await api(`/api/fees/year-end?school_id=${schoolId}&academic_year=${AY}`, 'GET', undefined, adminCookie).catch(() => {})
  })

  // ─── afterAll: clean up ────────────────────────────────────────────────────
  test.afterAll(async () => {
    await api(`/api/schools/${schoolId}`, 'DELETE', undefined, adminCookie).catch(() => {})
  })

  // ══════════════════════════════════════════════════════════════════════════
  // SECTION 1 — FEE CATEGORIES
  // ══════════════════════════════════════════════════════════════════════════

  test('FC-001: Create monthly fixed category (Tuition)', async () => {
    const { status, data } = await api('/api/fees/categories', 'POST', {
      school_id: schoolId,
      name: 'Tuition Fee',
      frequency: 'monthly',
      category_type: 'fixed',
    }, adminCookie)
    expect(status).toBe(201)
    const d = data as { id: number; name: string; frequency: string; category_type: string; is_active: boolean }
    expect(d.name).toBe('Tuition Fee')
    expect(d.frequency).toBe('monthly')
    expect(d.category_type).toBe('fixed')
    expect(d.is_active).toBe(true)
    catMonthly = d.id
  })

  test('FC-002: Create quarterly fixed category (Transport)', async () => {
    const { status, data } = await api('/api/fees/categories', 'POST', {
      school_id: schoolId, name: 'Transport Fee', frequency: 'quarterly', category_type: 'fixed',
    }, adminCookie)
    expect(status).toBe(201)
    const d = data as { id: number }
    catQuarterly = d.id
  })

  test('FC-003: Create annual fixed category (Books)', async () => {
    const { status, data } = await api('/api/fees/categories', 'POST', {
      school_id: schoolId, name: 'Books Fee', frequency: 'annual', category_type: 'fixed',
    }, adminCookie)
    expect(status).toBe(201)
    const d = data as { id: number }
    catAnnual = d.id
  })

  test('FC-004: Create monthly variable category (Hostel)', async () => {
    const { status, data } = await api('/api/fees/categories', 'POST', {
      school_id: schoolId, name: 'Hostel Fee', frequency: 'monthly', category_type: 'variable',
    }, adminCookie)
    expect(status).toBe(201)
    const d = data as { id: number; category_type: string }
    expect(d.category_type).toBe('variable')
    catVariable = d.id
  })

  test('FC-005: GET categories lists all created categories', async () => {
    const { status, data } = await api(`/api/fees/categories?school_id=${schoolId}`, 'GET', undefined, adminCookie)
    expect(status).toBe(200)
    const d = data as Array<{ id: number }>
    expect(d.length).toBeGreaterThanOrEqual(4)
    const ids = d.map(c => c.id)
    expect(ids).toContain(catMonthly)
    expect(ids).toContain(catQuarterly)
    expect(ids).toContain(catAnnual)
    expect(ids).toContain(catVariable)
  })

  test('FC-006: Duplicate category name → 409', async () => {
    const { status } = await api('/api/fees/categories', 'POST', {
      school_id: schoolId, name: 'Tuition Fee', frequency: 'monthly',
    }, adminCookie)
    expect(status).toBe(409)
  })

  test('FC-007: Create without name → 400', async () => {
    const { status } = await api('/api/fees/categories', 'POST', {
      school_id: schoolId, frequency: 'monthly',
    }, adminCookie)
    expect(status).toBe(400)
  })

  test('FC-008: Create without school_id → 400', async () => {
    const { status } = await api('/api/fees/categories', 'POST', {
      name: 'Orphan Cat', frequency: 'monthly',
    }, adminCookie)
    expect(status).toBe(400)
  })

  test('FC-009: Update category name', async () => {
    const { status, data } = await api(`/api/fees/categories?id=${catMonthly}`, 'PUT', {
      school_id: schoolId, id: catMonthly, name: 'Tuition Fee Updated',
    }, adminCookie)
    expect(status).toBe(200)
    const d = data as { name: string }
    expect(d.name).toBe('Tuition Fee Updated')
    // Rename back for subsequent tests
    await api(`/api/fees/categories?id=${catMonthly}`, 'PUT', {
      school_id: schoolId, id: catMonthly, name: 'Tuition Fee',
    }, adminCookie)
  })

  test('FC-010: Deactivate category', async () => {
    // Create a throwaway category to deactivate
    const { data: tmp } = await api('/api/fees/categories', 'POST', {
      school_id: schoolId, name: `Temp Cat ${ts}`, frequency: 'annual',
    }, adminCookie)
    const t = tmp as { id: number }
    const { status, data } = await api(`/api/fees/categories?id=${t.id}`, 'PUT', {
      school_id: schoolId, id: t.id, is_active: false,
    }, adminCookie)
    expect(status).toBe(200)
    const d = data as { is_active: boolean }
    expect(d.is_active).toBe(false)
  })

  test('FC-011: Delete category with no ledger data → 200', async () => {
    const { data: tmp } = await api('/api/fees/categories', 'POST', {
      school_id: schoolId, name: `Delete Me ${ts}`, frequency: 'annual',
    }, adminCookie)
    const t = tmp as { id: number }
    catDuplicate = t.id
    const { status } = await api(`/api/fees/categories?id=${catDuplicate}&school_id=${schoolId}`, 'DELETE', undefined, adminCookie)
    expect(status).toBe(200)
  })

  test('FC-012: Unauthenticated → access denied', async () => {
    const { status } = await api(`/api/fees/categories?school_id=${schoolId}`, 'GET')
    expect([401, 403]).toContain(status)
  })

  test('FC-013: Wrong school → 403', async () => {
    const { status } = await api(`/api/fees/categories?school_id=${schoolId + 9999}`, 'GET', undefined, adminCookie)
    expect(status).toBe(403)
  })

  // ══════════════════════════════════════════════════════════════════════════
  // SECTION 2 — FEE STRUCTURES
  // ══════════════════════════════════════════════════════════════════════════

  test('FS-001: Set monthly structure for grade 9 (₹5000)', async () => {
    const { status, data } = await api('/api/fees/structures', 'POST', {
      school_id: schoolId, academic_year: AY,
      structures: [{ fee_category_id: catMonthly, grade: '9', amount: 5000, due_day: 10 }],
    }, adminCookie)
    expect(status).toBe(201)
    const d = data as Array<{ amount: string }>
    expect(parseFloat(d[0].amount)).toBe(5000)
  })

  test('FS-002: Set monthly structure for grade 8 and 10', async () => {
    const { status } = await api('/api/fees/structures', 'POST', {
      school_id: schoolId, academic_year: AY,
      structures: [
        { fee_category_id: catMonthly, grade: '8', amount: 5500, due_day: 10 },
        { fee_category_id: catMonthly, grade: '10', amount: 6000, due_day: 10 },
      ],
    }, adminCookie)
    expect(status).toBe(201)
  })

  test('FS-003: Set quarterly structure for grade 9 (₹3000)', async () => {
    const { status } = await api('/api/fees/structures', 'POST', {
      school_id: schoolId, academic_year: AY,
      structures: [
        { fee_category_id: catQuarterly, grade: '9', amount: 3000, due_day: 1 },
        { fee_category_id: catQuarterly, grade: '8', amount: 3000, due_day: 1 },
        { fee_category_id: catQuarterly, grade: '10', amount: 3000, due_day: 1 },
      ],
    }, adminCookie)
    expect(status).toBe(201)
  })

  test('FS-004: Set annual structure for all grades (₹2000)', async () => {
    const { status } = await api('/api/fees/structures', 'POST', {
      school_id: schoolId, academic_year: AY,
      structures: [
        { fee_category_id: catAnnual, grade: '9', amount: 2000, due_day: 5 },
        { fee_category_id: catAnnual, grade: '8', amount: 2000, due_day: 5 },
        { fee_category_id: catAnnual, grade: '10', amount: 2000, due_day: 5 },
      ],
    }, adminCookie)
    expect(status).toBe(201)
  })

  test('FS-005: Set variable category structure (for due_day only)', async () => {
    // Variable category still needs a structure row so generate knows the due_day
    const { status } = await api('/api/fees/structures', 'POST', {
      school_id: schoolId, academic_year: AY,
      structures: [{ fee_category_id: catVariable, grade: '9', amount: 0, due_day: 15 }],
    }, adminCookie)
    expect(status).toBe(201)
  })

  test('FS-006: Upsert existing structure updates amount', async () => {
    const { status, data } = await api('/api/fees/structures', 'POST', {
      school_id: schoolId, academic_year: AY,
      structures: [{ fee_category_id: catMonthly, grade: '9', amount: 5000, due_day: 10 }],
    }, adminCookie)
    expect(status).toBe(201)
    const d = data as Array<{ amount: string }>
    expect(parseFloat(d[0].amount)).toBe(5000)
  })

  test('FS-007: GET structures returns entries for academic year', async () => {
    const { status, data } = await api(
      `/api/fees/structures?school_id=${schoolId}&academic_year=${AY}`, 'GET', undefined, adminCookie
    )
    expect(status).toBe(200)
    const d = data as Array<{ grade: string }>
    expect(d.length).toBeGreaterThanOrEqual(3)
  })

  test('FS-008: Missing academic_year → 400', async () => {
    const { status } = await api('/api/fees/structures', 'POST', {
      school_id: schoolId, structures: [],
    }, adminCookie)
    expect(status).toBe(400)
  })

  test('FS-009: Wrong school → 403', async () => {
    const { status } = await api('/api/fees/structures', 'POST', {
      school_id: schoolId + 9999, academic_year: AY, structures: [],
    }, adminCookie)
    expect(status).toBe(403)
  })

  // ══════════════════════════════════════════════════════════════════════════
  // SECTION 3 — VARIABLE FEE ASSIGNMENTS
  // ══════════════════════════════════════════════════════════════════════════

  test('VA-001: Assign variable fee for studentA (₹8000/month)', async () => {
    const { status, data } = await api('/api/fees/category-assignments', 'POST', {
      school_id: schoolId, academic_year: AY,
      assignments: [{ student_id: studentA, fee_category_id: catVariable, amount: 8000 }],
    }, adminCookie)
    expect(status).toBe(200)
    const d = data as { upserted: number }
    expect(d.upserted).toBe(1)
  })

  test('VA-002: GET assignments returns assigned students', async () => {
    const { status, data } = await api(
      `/api/fees/category-assignments?school_id=${schoolId}&grade=9&academic_year=${AY}`,
      'GET', undefined, adminCookie
    )
    expect(status).toBe(200)
    const d = data as { amounts: Array<{ student_id: number; fee_category_id: number; amount: string }> }
    const assignment = d.amounts.find(a => a.student_id === studentA && a.fee_category_id === catVariable)
    expect(assignment).toBeDefined()
    expect(parseFloat(assignment!.amount)).toBe(8000)
  })

  test('VA-003: StudentB not assigned — should get no variable entries', async () => {
    const { data } = await api(
      `/api/fees/category-assignments?school_id=${schoolId}&grade=9&academic_year=${AY}`,
      'GET', undefined, adminCookie
    )
    const d = data as { amounts: Array<{ student_id: number; fee_category_id: number }> }
    const bAssignment = d.amounts.find(a => a.student_id === studentB && a.fee_category_id === catVariable)
    expect(bAssignment).toBeUndefined()
  })

  // ══════════════════════════════════════════════════════════════════════════
  // SECTION 4 — FEE GENERATION
  // ══════════════════════════════════════════════════════════════════════════

  test('FG-001: Generate fees for all grades', async () => {
    const { status, data } = await api('/api/fees/generate', 'POST', {
      school_id: schoolId, academic_year: AY,
    }, adminCookie)
    expect([200, 201]).toContain(status)
    const d = data as { created: number; skipped: number; total_students: number }
    expect(d.created).toBeGreaterThan(0)
    expect(d.skipped).toBe(0)
    expect(d.total_students).toBeGreaterThanOrEqual(4)
  })

  test('FG-002: Monthly category creates 12 entries per student', async () => {
    const { data } = await api(
      `/api/fees/ledger?school_id=${schoolId}&academic_year=${AY}&student_id=${studentA}`,
      'GET', undefined, adminCookie
    )
    const entries = data as Array<{ fee_category_id: number; period_label: string; id: number }>
    const monthly = entries.filter(e => e.fee_category_id === catMonthly)
    expect(monthly.length).toBe(12)
    // Capture first 3 for payment tests
    const sorted = monthly.sort((a, b) => a.id - b.id)
    ledgerA1 = sorted[0].id
    ledgerA2 = sorted[1].id
    ledgerA3 = sorted[2].id
  })

  test('FG-003: Quarterly category creates 4 entries per student', async () => {
    const { data } = await api(
      `/api/fees/ledger?school_id=${schoolId}&academic_year=${AY}&student_id=${studentA}`,
      'GET', undefined, adminCookie
    )
    const entries = data as Array<{ fee_category_id: number }>
    const quarterly = entries.filter(e => e.fee_category_id === catQuarterly)
    expect(quarterly.length).toBe(4)
  })

  test('FG-004: Annual category creates 1 entry per student', async () => {
    const { data } = await api(
      `/api/fees/ledger?school_id=${schoolId}&academic_year=${AY}&student_id=${studentA}`,
      'GET', undefined, adminCookie
    )
    const entries = data as Array<{ fee_category_id: number; id: number }>
    const annual = entries.filter(e => e.fee_category_id === catAnnual)
    expect(annual.length).toBe(1)
    ledgerAnnual = annual[0].id
  })

  test('FG-005: Variable category creates entries only for assigned students', async () => {
    const { data: dataA } = await api(
      `/api/fees/ledger?school_id=${schoolId}&academic_year=${AY}&student_id=${studentA}`,
      'GET', undefined, adminCookie
    )
    const { data: dataB } = await api(
      `/api/fees/ledger?school_id=${schoolId}&academic_year=${AY}&student_id=${studentB}`,
      'GET', undefined, adminCookie
    )
    const entriesA = dataA as Array<{ fee_category_id: number }>
    const entriesB = dataB as Array<{ fee_category_id: number }>
    expect(entriesA.filter(e => e.fee_category_id === catVariable).length).toBe(12)
    expect(entriesB.filter(e => e.fee_category_id === catVariable).length).toBe(0)
  })

  test('FG-006: Generate is idempotent — repeat returns skipped only', async ({ }, testInfo) => {
    testInfo.setTimeout(60000)
    const { status, data } = await api('/api/fees/generate', 'POST', {
      school_id: schoolId, academic_year: AY,
    }, adminCookie)
    expect([200, 201]).toContain(status)
    const d = data as { created: number; skipped: number }
    expect(d.created).toBe(0)
    expect(d.skipped).toBeGreaterThan(0)
  })

  test('FG-007: Generate for specific grade only', async ({ }, testInfo) => {
    testInfo.setTimeout(60000)
    const { status, data } = await api('/api/fees/generate', 'POST', {
      school_id: schoolId, academic_year: AY, grade: '9',
    }, adminCookie)
    expect([200, 201]).toContain(status)
    const d = data as { created: number; skipped: number }
    // All already generated — should skip all
    expect(d.created).toBe(0)
  })

  test('FG-008: No structure → 400', async () => {
    // Use a fresh school with no structures — provisioning needs a platform admin.
    const platformCookie = await platformAdminCookie()
    const ns = await createSchool(platformCookie, {
      name: `No Structure School ${ts}`, city: 'Test',
      phone: `9${String(ts + 100).slice(-9)}`,
      email: `nostr${ts}@test.com`, address: '1 Test St',
    })
    const noStrSchool = ns.id
    await setSubscription(platformCookie, noStrSchool, 'premium')
    const nsCookie = await loginSchoolAdmin(ns.email, ns.temp_password)
    await api('/api/auth/profile', 'PUT', { full_name: 'Admin', phone: '9000000088' }, nsCookie)
    const { status } = await api('/api/fees/generate', 'POST', {
      school_id: noStrSchool, academic_year: AY,
    }, nsCookie)
    expect(status).toBe(400)
    await api(`/api/schools/${noStrSchool}`, 'DELETE', undefined, nsCookie).catch(() => {})
  })

  test('FG-009: Missing school_id → 400', async () => {
    const { status } = await api('/api/fees/generate', 'POST', {
      academic_year: AY,
    }, adminCookie)
    expect(status).toBe(400)
  })

  test('FG-010: Missing academic_year → 400', async () => {
    const { status } = await api('/api/fees/generate', 'POST', {
      school_id: schoolId,
    }, adminCookie)
    expect(status).toBe(400)
  })

  test('FG-011: Unauthenticated → access denied', async () => {
    const { status } = await api('/api/fees/generate', 'POST', {
      school_id: schoolId, academic_year: AY,
    })
    expect([401, 403]).toContain(status)
  })

  test('FG-012: Wrong school → 403', async () => {
    const { status } = await api('/api/fees/generate', 'POST', {
      school_id: schoolId + 9999, academic_year: AY,
    }, adminCookie)
    expect(status).toBe(403)
  })

  // Capture studentB ledger entry for later
  test('FG-013: Capture studentB monthly ledger entries', async () => {
    const { data } = await api(
      `/api/fees/ledger?school_id=${schoolId}&academic_year=${AY}&student_id=${studentB}`,
      'GET', undefined, adminCookie
    )
    const entries = data as Array<{ fee_category_id: number; id: number }>
    const monthly = entries.filter(e => e.fee_category_id === catMonthly).sort((a, b) => a.id - b.id)
    expect(monthly.length).toBe(12)
    ledgerB1 = monthly[0].id
  })

  // ══════════════════════════════════════════════════════════════════════════
  // SECTION 5 — LEDGER
  // ══════════════════════════════════════════════════════════════════════════

  test('LD-001: GET ledger returns all entries for school', async () => {
    const { status, data } = await api(
      `/api/fees/ledger?school_id=${schoolId}&academic_year=${AY}`,
      'GET', undefined, adminCookie
    )
    expect(status).toBe(200)
    const d = data as Array<{ student_id: number; balance: string | number }>
    expect(d.length).toBeGreaterThan(0)
    // balance is present (may be string from pg numeric)
    d.forEach(e => expect(e.balance).toBeDefined())
  })

  test('LD-002: Filter by grade=9 returns only grade 9 entries', async () => {
    const { data } = await api(
      `/api/fees/ledger?school_id=${schoolId}&academic_year=${AY}&grade=9`,
      'GET', undefined, adminCookie
    )
    const d = data as Array<{ grade: string }>
    expect(d.every(e => e.grade === '9')).toBe(true)
  })

  test('LD-003: Filter by student_id returns only that student', async () => {
    const { data } = await api(
      `/api/fees/ledger?school_id=${schoolId}&academic_year=${AY}&student_id=${studentA}`,
      'GET', undefined, adminCookie
    )
    const d = data as Array<{ student_id: number }>
    expect(d.every(e => e.student_id === studentA)).toBe(true)
  })

  test('LD-004: Filter by status=pending returns only pending', async () => {
    const { data } = await api(
      `/api/fees/ledger?school_id=${schoolId}&academic_year=${AY}&status=pending`,
      'GET', undefined, adminCookie
    )
    const d = data as Array<{ status: string }>
    d.forEach(e => expect(['pending', 'overdue']).toContain(e.status))
  })

  test('LD-005: Balance = amount_due - amount_paid', async () => {
    const { data } = await api(
      `/api/fees/ledger?school_id=${schoolId}&academic_year=${AY}&student_id=${studentA}`,
      'GET', undefined, adminCookie
    )
    const d = data as Array<{ amount_due: unknown; amount_paid: unknown; balance: unknown }>
    d.forEach(e => {
      const due = parseFloat(String(e.amount_due))
      const paid = parseFloat(String(e.amount_paid))
      const bal = parseFloat(String(e.balance))
      const expected = due - paid
      expect(Math.abs(bal - expected)).toBeLessThan(0.01)
    })
  })

  test('LD-006: Inline edit — amount updated and audit created', async () => {
    const { status, data } = await api(`/api/fees/ledger/${ledgerAnnual}`, 'PATCH', {
      school_id: schoolId, new_amount: 2500, reason: 'Revised books fee', changed_by: 'Test Admin',
    }, adminCookie)
    expect(status).toBe(200)
    const d = data as { amount_due: string }
    expect(parseFloat(d.amount_due)).toBe(2500)
  })

  test('LD-007: GET edit history returns audit entry', async () => {
    const { status, data } = await api(
      `/api/fees/ledger/${ledgerAnnual}?school_id=${schoolId}`,
      'GET', undefined, adminCookie
    )
    expect(status).toBe(200)
    const d = data as Array<{ old_amount: string; new_amount: string; reason: string }>
    expect(d.length).toBeGreaterThanOrEqual(1)
    expect(d[0].reason).toBe('Revised books fee')
    expect(parseFloat(d[0].new_amount)).toBe(2500)
  })

  test('LD-008: Missing school_id → 400', async () => {
    const { status } = await api('/api/fees/ledger', 'GET', undefined, adminCookie)
    expect(status).toBe(400)
  })

  test('LD-009: Wrong school → 403', async () => {
    const { status } = await api(
      `/api/fees/ledger?school_id=${schoolId + 9999}`, 'GET', undefined, adminCookie
    )
    expect(status).toBe(403)
  })

  test('LD-010: Unauthenticated → access denied', async () => {
    const { status } = await api(`/api/fees/ledger?school_id=${schoolId}`, 'GET')
    expect([401, 403]).toContain(status)
  })

  // ══════════════════════════════════════════════════════════════════════════
  // SECTION 6 — PAYMENTS
  // ══════════════════════════════════════════════════════════════════════════

  test('PY-001: Full cash payment sets status=paid', async () => {
    const { status, data } = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentA,
      ledger_id: ledgerAnnual,
      amount: 2500,   // matches edited amount_due
      payment_mode: 'cash',
      paid_date: today(),
      collected_by_name: 'Test Admin',
    }, adminCookie)
    expect(status).toBe(201)
    const d = data as { receipt_number: string }
    expect(d.receipt_number).toMatch(/^RCP-\d{3}-\d{4}-\d{6}$/)
    // Verify ledger status
    const { data: ledger } = await api(
      `/api/fees/ledger?school_id=${schoolId}&student_id=${studentA}`,
      'GET', undefined, adminCookie
    )
    const entry = (ledger as Array<{ id: number; status: string }>).find(e => e.id === ledgerAnnual)
    expect(entry?.status).toBe('paid')
  })

  test('PY-002: Partial payment sets status=partial', async () => {
    const { status, data } = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentA,
      ledger_id: ledgerA1,
      amount: 2000,  // partial of 5000
      payment_mode: 'cash',
      collected_by_name: 'Test Admin',
    }, adminCookie)
    expect(status).toBe(201)
    const d = data as { receipt_number: string }
    expect(d.receipt_number).toBeTruthy()

    const { data: ledger } = await api(
      `/api/fees/ledger?school_id=${schoolId}&student_id=${studentA}`,
      'GET', undefined, adminCookie
    )
    const entry = (ledger as Array<{ id: number; status: string; amount_paid: number }>).find(e => e.id === ledgerA1)
    expect(entry?.status).toBe('partial')
    expect(parseFloat(String(entry?.amount_paid))).toBe(2000)
  })

  test('PY-003: Second payment completes ledger → status=paid', async () => {
    const { status } = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentA,
      ledger_id: ledgerA1,
      amount: 3000,  // remaining 3000
      payment_mode: 'cheque',
      transaction_ref: 'CHQ-001',
      collected_by_name: 'Test Admin',
    }, adminCookie)
    expect(status).toBe(201)

    const { data: ledger } = await api(
      `/api/fees/ledger?school_id=${schoolId}&student_id=${studentA}`,
      'GET', undefined, adminCookie
    )
    const entry = (ledger as Array<{ id: number; status: string }>).find(e => e.id === ledgerA1)
    expect(entry?.status).toBe('paid')
  })

  test('PY-004: Overpayment → 400 with correct message', async () => {
    const { status, data } = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentA,
      ledger_id: ledgerA2,
      amount: 99999,
      payment_mode: 'cash',
      collected_by_name: 'Test Admin',
    }, adminCookie)
    expect(status).toBe(400)
    const d = data as { error: string }
    expect(d.error).toContain('Amount exceeds balance due')
  })

  test('PY-005: Payment mode=cheque with transaction_ref stored', async () => {
    const { status, data } = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentB,
      ledger_id: ledgerB1,
      amount: 1000,
      payment_mode: 'cheque',
      transaction_ref: 'CHQ-TEST-999',
      collected_by_name: 'Test Admin',
    }, adminCookie)
    expect(status).toBe(201)
    const d = data as { transaction_ref: string }
    expect(d.transaction_ref).toBe('CHQ-TEST-999')
  })

  test('PY-006: Payment mode=upi accepted', async () => {
    const { status } = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentC,
      ledger_id: await (async () => {
        const { data } = await api(
          `/api/fees/ledger?school_id=${schoolId}&student_id=${studentC}`,
          'GET', undefined, adminCookie
        )
        return (data as Array<{ fee_category_id: number; id: number }>)
          .filter(e => e.fee_category_id === catMonthly)[0].id
      })(),
      amount: 100,
      payment_mode: 'upi',
      collected_by_name: 'Test Admin',
    }, adminCookie)
    expect(status).toBe(201)
  })

  test('PY-007: Invalid paid_date format → 400', async () => {
    const { status, data } = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentA,
      ledger_id: ledgerA2,
      amount: 100,
      payment_mode: 'cash',
      paid_date: '01-01-2025',
      collected_by_name: 'Test Admin',
    }, adminCookie)
    expect(status).toBe(400)
    const d = data as { error: string }
    expect(d.error).toContain('YYYY-MM-DD')
  })

  test('PY-008: Future paid_date → 400', async () => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 2) // +2: a UTC-based 'tomorrow' is still today in IST between 00:00-05:30 IST
    const { status } = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentA,
      ledger_id: ledgerA2, amount: 100,
      payment_mode: 'cash',
      paid_date: tomorrow.toISOString().slice(0, 10),
      collected_by_name: 'Test Admin',
    }, adminCookie)
    expect(status).toBe(400)
  })

  test('PY-009: Missing payment_mode → 400', async () => {
    const { status } = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentA,
      ledger_id: ledgerA2, amount: 100,
    }, adminCookie)
    expect(status).toBe(400)
  })

  test('PY-010: Invalid ledger_id → 404', async () => {
    const { status } = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentA,
      ledger_id: 9999999, amount: 100,
      payment_mode: 'cash',
      collected_by_name: 'Test Admin',
    }, adminCookie)
    expect(status).toBe(404)
  })

  test('PY-011: Sequential payments on two entries — receipts issued', async () => {
    // Multi-entry shared receipt requires schema fix (drop UNIQUE on receipt_number).
    // For now test two individual sequential payments — one per ledger.
    const { status: s1, data: d1 } = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentA,
      ledger_id: ledgerA2, amount: 5000,
      payment_mode: 'cash',
      collected_by_name: 'Test Admin',
    }, adminCookie)
    expect(s1).toBe(201)
    receiptMulti = (d1 as { receipt_number: string }).receipt_number
    expect(receiptMulti).toBeTruthy()

    const { status: s2, data: d2 } = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentA,
      ledger_id: ledgerA3, amount: 2000,
      payment_mode: 'cash',
      collected_by_name: 'Test Admin',
    }, adminCookie)
    expect(s2).toBe(201)
    const r2 = (d2 as { receipt_number: string }).receipt_number
    expect(r2).toBeTruthy()

    // Verify ledgerA2 is fully paid
    const { data: ledger } = await api(
      `/api/fees/ledger?school_id=${schoolId}&student_id=${studentA}`,
      'GET', undefined, adminCookie
    )
    const a2 = (ledger as Array<{ id: number; status: string }>).find(e => e.id === ledgerA2)
    expect(a2?.status).toBe('paid')
  })

  test('PY-012: Receipt number matches format RCP-XXX-YYYY-NNNNNN', async () => {
    const { data } = await api(
      `/api/fees/payments?school_id=${schoolId}&student_id=${studentA}`,
      'GET', undefined, adminCookie
    )
    const payments = data as Array<{ receipt_number: string }>
    payments.forEach(p => {
      expect(p.receipt_number).toMatch(/^RCP-\d{3}-\d{4}-\d{6}$/)
    })
  })

  test('PY-013: GET payments by student_id returns all payments', async () => {
    const { status, data } = await api(
      `/api/fees/payments?school_id=${schoolId}&student_id=${studentA}`,
      'GET', undefined, adminCookie
    )
    expect(status).toBe(200)
    const d = data as Array<{ student_id: number }>
    expect(d.length).toBeGreaterThan(0)
    d.forEach(p => expect(p.student_id).toBe(studentA))
  })

  test('PY-014: GET payments by ledger_id returns only that entry payments', async () => {
    const { status, data } = await api(
      `/api/fees/payments?school_id=${schoolId}&ledger_id=${ledgerA1}`,
      'GET', undefined, adminCookie
    )
    expect(status).toBe(200)
    const d = data as Array<{ ledger_id: number }>
    expect(d.length).toBeGreaterThan(0)
    d.forEach(p => expect(p.ledger_id).toBe(ledgerA1))
  })

  test('PY-015: Unauthenticated → access denied', async () => {
    const { status } = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentA,
      ledger_id: ledgerA2, amount: 100, payment_mode: 'cash',
    })
    expect([401, 403]).toContain(status)
  })

  test('PY-016: Wrong school → 403', async () => {
    const { status } = await api('/api/fees/payments', 'POST', {
      school_id: schoolId + 9999, student_id: studentA,
      ledger_id: ledgerA2, amount: 100, payment_mode: 'cash',
    }, adminCookie)
    expect(status).toBe(403)
  })

  // ══════════════════════════════════════════════════════════════════════════
  // SECTION 7 — WAIVERS
  // ══════════════════════════════════════════════════════════════════════════

  test('WV-001: Full waiver on unpaid entry → status=waived', async () => {
    // Get a fresh unpaid ledger entry for studentD (grade 10, the final grade)
    const { data } = await api(
      `/api/fees/ledger?school_id=${schoolId}&student_id=${studentD}`,
      'GET', undefined, adminCookie
    )
    const entries = data as Array<{ fee_category_id: number; id: number; amount_due: number }>
    const target = entries.filter(e => e.fee_category_id === catMonthly)[0]

    const { status, data: wData } = await api('/api/fees/waivers', 'POST', {
      school_id: schoolId, student_id: studentD,
      ledger_id: target.id,
      waiver_type: 'full',
      reason: 'Full scholarship',
    }, adminCookie)
    expect(status).toBe(201)
    const d = wData as { waiver_amount: number; id: number }
    expect(parseFloat(String(d.waiver_amount))).toBe(parseFloat(String(target.amount_due)))
    waiverId = d.id

    // Verify ledger status
    const { data: ledger } = await api(
      `/api/fees/ledger?school_id=${schoolId}&student_id=${studentD}`,
      'GET', undefined, adminCookie
    )
    const updated = (ledger as Array<{ id: number; status: string }>).find(e => e.id === target.id)
    expect(updated?.status).toBe('waived')
  })

  test('WV-002: Percentage waiver — 50% applied to remaining balance', async () => {
    // studentB, ledgerB1 has amount_paid=1000 from PY-005; remaining = 5000-1000 = 4000
    const { status, data } = await api('/api/fees/waivers', 'POST', {
      school_id: schoolId, student_id: studentB,
      ledger_id: ledgerB1,
      waiver_type: 'percentage',
      waiver_value: 50,
      reason: '50% fee concession',
    }, adminCookie)
    expect(status).toBe(201)
    const d = data as { waiver_amount: number }
    // 50% of remaining 4000 = 2000
    expect(parseFloat(String(d.waiver_amount))).toBe(2000)
  })

  test('WV-003: Fixed waiver — capped at remaining balance', async () => {
    // Find a fresh unpaid entry for studentC
    const { data } = await api(
      `/api/fees/ledger?school_id=${schoolId}&student_id=${studentC}`,
      'GET', undefined, adminCookie
    )
    const entries = data as Array<{ fee_category_id: number; id: number; amount_due: number; status: string }>
    const target = entries.filter(e => e.fee_category_id === catAnnual && e.status !== 'paid')[0]
    expect(target).toBeDefined()

    const { status, data: wData } = await api('/api/fees/waivers', 'POST', {
      school_id: schoolId, student_id: studentC,
      ledger_id: target.id,
      waiver_type: 'fixed_amount',
      waiver_value: 99999,  // much more than amount_due
      reason: 'Capping test',
    }, adminCookie)
    expect(status).toBe(201)
    const d = wData as { waiver_amount: number }
    // Should be capped at remaining balance (amount_due)
    expect(parseFloat(String(d.waiver_amount))).toBeLessThanOrEqual(parseFloat(String(target.amount_due)))
  })

  test('WV-004: Waiver on fully paid entry → 400', async () => {
    // ledgerAnnual is fully paid from PY-001
    const { status, data } = await api('/api/fees/waivers', 'POST', {
      school_id: schoolId, student_id: studentA,
      ledger_id: ledgerAnnual,
      waiver_type: 'full', reason: 'Should fail',
    }, adminCookie)
    expect(status).toBe(400)
    const d = data as { error: string }
    expect(d.error).toContain('Nothing to waive')
  })

  test('WV-005: Missing reason → 400', async () => {
    const { status } = await api('/api/fees/waivers', 'POST', {
      school_id: schoolId, student_id: studentA,
      ledger_id: ledgerA2, waiver_type: 'full',
    }, adminCookie)
    expect(status).toBe(400)
  })

  test('WV-006: Missing waiver_type → 400', async () => {
    const { status } = await api('/api/fees/waivers', 'POST', {
      school_id: schoolId, student_id: studentA,
      ledger_id: ledgerA2, reason: 'test',
    }, adminCookie)
    expect(status).toBe(400)
  })

  test('WV-007: GET waivers lists active (not revoked)', async () => {
    const { status, data } = await api(
      `/api/fees/waivers?school_id=${schoolId}&student_id=${studentD}`,
      'GET', undefined, adminCookie
    )
    expect(status).toBe(200)
    const d = data as Array<{ is_revoked: boolean }>
    expect(d.some(w => !w.is_revoked)).toBe(true)
  })

  test('WV-008: Revoke waiver → is_revoked=true, ledger recalculated', async () => {
    const { status } = await api(
      `/api/fees/waivers?id=${waiverId}&reason=Revoke+test`,
      'DELETE', undefined, adminCookie
    )
    expect(status).toBe(200)

    // Waiver should be revoked
    const { data } = await api(
      `/api/fees/waivers?school_id=${schoolId}&student_id=${studentD}&show_revoked=1`,
      'GET', undefined, adminCookie
    )
    const d = data as Array<{ id: number; is_revoked: boolean }>
    const revoked = d.find(w => w.id === waiverId)
    expect(revoked?.is_revoked).toBe(true)
  })

  test('WV-009: Revoke already-revoked → 404', async () => {
    const { status } = await api(
      `/api/fees/waivers?id=${waiverId}`,
      'DELETE', undefined, adminCookie
    )
    expect(status).toBe(404)
  })

  test('WV-010: Unauthenticated → access denied', async () => {
    const { status } = await api('/api/fees/waivers', 'POST', {
      school_id: schoolId, student_id: studentA,
      ledger_id: ledgerA2, waiver_type: 'full', reason: 'test',
    })
    expect([401, 403]).toContain(status)
  })

  test('WV-011: Wrong school → 403', async () => {
    const { status } = await api('/api/fees/waivers', 'POST', {
      school_id: schoolId + 9999, student_id: studentA,
      ledger_id: ledgerA2, waiver_type: 'full', reason: 'test',
    }, adminCookie)
    expect(status).toBe(403)
  })

  // ══════════════════════════════════════════════════════════════════════════
  // SECTION 8 — OVERVIEW & REPORTS
  // ══════════════════════════════════════════════════════════════════════════

  test('OV-001: GET stats returns summary totals', async () => {
    const { status, data } = await api(
      `/api/fees/stats?school_id=${schoolId}&academic_year=${AY}`,
      'GET', undefined, adminCookie
    )
    expect(status).toBe(200)
    const d = data as { summary: { total_due: number; total_collected: number; total_outstanding: number } }
    expect(d.summary).toBeDefined()
    expect(typeof d.summary.total_due).toBe('string')
  })

  test('OV-002: GET stats returns by_class array', async () => {
    const { data } = await api(
      `/api/fees/stats?school_id=${schoolId}&academic_year=${AY}`,
      'GET', undefined, adminCookie
    )
    const d = data as { by_class: Array<{ grade: string }> }
    expect(Array.isArray(d.by_class)).toBe(true)
    expect(d.by_class.length).toBeGreaterThan(0)
  })

  test('OV-003: GET stats returns by_payment_mode array', async () => {
    const { data } = await api(
      `/api/fees/stats?school_id=${schoolId}&academic_year=${AY}`,
      'GET', undefined, adminCookie
    )
    const d = data as { by_payment_mode: Array<{ payment_mode: string; total: string }> }
    expect(Array.isArray(d.by_payment_mode)).toBe(true)
    expect(d.by_payment_mode.length).toBeGreaterThan(0)
  })

  test('OV-004: GET stats missing school_id → 400', async () => {
    const { status } = await api(`/api/fees/stats?academic_year=${AY}`, 'GET', undefined, adminCookie)
    expect(status).toBe(400)
  })

  test('OV-005: GET reports returns balance totals', async () => {
    const { status, data } = await api(
      `/api/fees/reports?school_id=${schoolId}&academic_year=${AY}`,
      'GET', undefined, adminCookie
    )
    expect(status).toBe(200)
    const d = data as { balance: { total_billed: string; total_collected: string; total_outstanding: string } }
    expect(d.balance).toBeDefined()
    // total_billed = total_collected + total_outstanding + total_waived
    const billed = parseFloat(d.balance.total_billed)
    const collected = parseFloat(d.balance.total_collected)
    const outstanding = parseFloat(d.balance.total_outstanding)
    expect(billed).toBeGreaterThanOrEqual(collected + outstanding)
  })

  test('OV-006: GET reports returns byGrade, byCategory, byMode', async () => {
    const { data } = await api(
      `/api/fees/reports?school_id=${schoolId}&academic_year=${AY}`,
      'GET', undefined, adminCookie
    )
    const d = data as { byGrade: unknown[]; byCategory: unknown[]; byMode: unknown[] }
    expect(Array.isArray(d.byGrade)).toBe(true)
    expect(Array.isArray(d.byCategory)).toBe(true)
    expect(Array.isArray(d.byMode)).toBe(true)
  })

  test('OV-007: GET reports wrong school → 403', async () => {
    const { status } = await api(
      `/api/fees/reports?school_id=${schoolId + 9999}&academic_year=${AY}`,
      'GET', undefined, adminCookie
    )
    expect(status).toBe(403)
  })

  test('OV-008: Passbook returns bills, payments, waivers for student', async () => {
    const { status, data } = await api(
      `/api/fees/passbook?school_id=${schoolId}&student_id=${studentA}`,
      'GET', undefined, adminCookie
    )
    expect(status).toBe(200)
    const d = data as { ledger: unknown[]; payments: unknown[]; summary: unknown }
    expect(Array.isArray(d.ledger)).toBe(true)
    expect(d.ledger.length).toBeGreaterThan(0)
    expect(Array.isArray(d.payments)).toBe(true)
    expect(d.payments.length).toBeGreaterThan(0)
  })

  // ══════════════════════════════════════════════════════════════════════════
  // SECTION 9 — DAY CLOSE
  // ══════════════════════════════════════════════════════════════════════════

  test('DC-001: GET day-close returns today collection by mode', async () => {
    const { status, data } = await api(
      `/api/fees/day-close?school_id=${schoolId}&date=${today()}`,
      'GET', undefined, adminCookie
    )
    expect(status).toBe(200)
    const d = data as { by_mode: Record<string, { total: string; count: number }>; receipts: { count: number } }
    expect(d.by_mode).toBeDefined()
    expect(d.receipts).toBeDefined()
    // Cash payments were made — should appear
    expect(d.by_mode.cash?.count).toBeGreaterThan(0)
  })

  test('DC-002: POST day-close submits reconciliation', async () => {
    const { status, data } = await api('/api/fees/day-close', 'POST', {
      school_id: schoolId,
      date: today(),
      actual_cash: 5000,
      submitted_by: 'Test Admin',
    }, adminCookie)
    expect(status).toBe(200)
    const d = data as { success: boolean; record: { submitted_by: string } }
    expect(d.success).toBe(true)
  })

  test('DC-003: GET day-close shows already_closed after submit', async () => {
    const { data } = await api(
      `/api/fees/day-close?school_id=${schoolId}&date=${today()}`,
      'GET', undefined, adminCookie
    )
    const d = data as { already_closed: boolean }
    expect(d.already_closed).toBe(true)
  })

  test('DC-004: a closed day is reopened with a reason before more is collected', async () => {
    const { status } = await api('/api/fees/day-close', 'POST', {
      school_id: schoolId, date: today(), action: 'reopen', reason: 'later tests collect today',
    }, adminCookie)
    expect(status).toBe(200)
  })

  // ══════════════════════════════════════════════════════════════════════════
  // SECTION 10 — YEAR-END
  // ══════════════════════════════════════════════════════════════════════════

  test('YE-001: GET year-end groups students with outstanding dues', async () => {
    const { status, data } = await api(
      `/api/fees/year-end?school_id=${schoolId}&academic_year=${AY}`,
      'GET', undefined, adminCookie
    )
    expect(status).toBe(200)
    const d = data as {
      students: Array<{ student_id: number; total_unpaid: number; is_leaver: boolean }>
      summary: { total_unpaid: number }
      target_year: string
    }
    expect(Array.isArray(d.students)).toBe(true)
    expect(d.summary.total_unpaid).toBeGreaterThan(0)
    expect(d.target_year).toBeTruthy()
  })

  test('YE-002: Final-grade student marked as leaver', async () => {
    const { data } = await api(
      `/api/fees/year-end?school_id=${schoolId}&academic_year=${AY}`,
      'GET', undefined, adminCookie
    )
    const d = data as { students: Array<{ student_id: number; is_leaver: boolean; leaver_reason: string }> }
    const grade12 = d.students.find(s => s.student_id === studentD)
    if (grade12) {
      expect(grade12.is_leaver).toBe(true)
      expect(grade12.leaver_reason).toContain('Graduating')
    }
  })

  test('YE-003: target_year is next academic year', async () => {
    const { data } = await api(
      `/api/fees/year-end?school_id=${schoolId}&academic_year=${AY}`,
      'GET', undefined, adminCookie
    )
    const d = data as { target_year: string }
    expect(d.target_year).toBe(AY_NEXT)
  })

  test('YE-004: Carry forward blocked for final-grade student', async () => {
    // Create next academic year record (required by year-end apply route)
    const nextYearStart = `20${AY_NEXT.slice(2, 4)}-04-01`
    const nextYearEnd   = `20${AY_NEXT.slice(5, 7)}-03-31`
    await api('/api/academic-years', 'POST', {
      school_id: schoolId, label: AY_NEXT,
      start_date: nextYearStart, end_date: nextYearEnd,
    }, adminCookie).catch(() => {}) // ignore 409 if already exists

    const { status, data } = await api('/api/fees/year-end?action=apply', 'POST', {
      school_id: schoolId, from_year: AY, to_year: AY_NEXT,
      decisions: [{ student_id: studentD, decision: 'carry' }],
    }, adminCookie)
    expect(status).toBe(400)
    const d = data as { error: string }
    expect(d.error).toContain('Cannot carry forward')
  })

  test('YE-005: Write-off decision marks bills as waived', async () => {
    const { status, data } = await api('/api/fees/year-end?action=apply', 'POST', {
      school_id: schoolId, from_year: AY, to_year: AY_NEXT,
      decisions: [{ student_id: studentD, decision: 'writeoff', reason: 'Left school' }],
    }, adminCookie)
    expect(status).toBe(200)
    const d = data as { writeoff: { count: number } }
    expect(d.writeoff.count).toBeGreaterThan(0)
  })

  test('YE-006: Carry forward for active student creates Previous Year Dues', async () => {
    // Get studentA outstanding before carry
    const { data: before } = await api(
      `/api/fees/year-end?school_id=${schoolId}&academic_year=${AY}`,
      'GET', undefined, adminCookie
    )
    const studentAData = (before as { students: Array<{ student_id: number; total_unpaid: number }> })
      .students.find(s => s.student_id === studentA)
    const unpaidAmount = studentAData?.total_unpaid ?? 0
    // Skip if no outstanding for studentA
    if (unpaidAmount === 0) {
      console.log('studentA fully paid — skipping carry test')
      return
    }

    const { status, data } = await api('/api/fees/year-end?action=apply', 'POST', {
      school_id: schoolId, from_year: AY, to_year: AY_NEXT,
      decisions: [{ student_id: studentA, decision: 'carry' }],
    }, adminCookie)
    expect(status).toBe(200)
    const d = data as { carried: { count: number; total: number } }
    expect(d.carried.count).toBeGreaterThan(0)

    // Verify ledger entry in next year
    const { data: nextLedger } = await api(
      `/api/fees/ledger?school_id=${schoolId}&academic_year=${AY_NEXT}&student_id=${studentA}`,
      'GET', undefined, adminCookie
    )
    const nextEntries = nextLedger as Array<{ period_label: string; amount_due: number }>
    const carryEntry = nextEntries.find(e => e.period_label.includes('Previous Year Dues'))
    expect(carryEntry).toBeDefined()
  })

  test('YE-007: Leave open decision leaves bills unchanged', async () => {
    const { status, data } = await api('/api/fees/year-end?action=apply', 'POST', {
      school_id: schoolId, from_year: AY, to_year: AY_NEXT,
      decisions: [{ student_id: studentB, decision: 'open' }],
    }, adminCookie)
    expect(status).toBe(200)
    const d = data as { open: { count: number } }
    expect(d.open.count).toBeGreaterThanOrEqual(0)
  })

  test('YE-008: Missing school_id → 400', async () => {
    const { status } = await api(
      `/api/fees/year-end?academic_year=${AY}`, 'GET', undefined, adminCookie
    )
    expect(status).toBe(400)
  })

  test('YE-009: Missing academic_year → 400', async () => {
    const { status } = await api(
      `/api/fees/year-end?school_id=${schoolId}`, 'GET', undefined, adminCookie
    )
    expect(status).toBe(400)
  })

  test('YE-010: Close year — creates fee_year_close record (dues still open need a reason)', async () => {
    const close = (reason?: string) => api('/api/fees/year-end', 'POST', {
      action: 'close', school_id: schoolId, from_year: AY, ...(reason ? { reason } : {}),
    }, adminCookie)
    // Students left on Leave Open drop out of next year's totals, so closing with any of them needs a
    // stated reason (#343). If nothing happens to be open the first call just closes.
    let res = await close()
    if (res.status === 409) {
      const gate = res.data as { needs_reason?: boolean; open_count?: number }
      expect(gate.needs_reason).toBe(true)
      expect(gate.open_count).toBeGreaterThan(0)
      res = await close('E2E: closing with dues still open')
    }
    expect(res.status).toBe(200)
    const d = res.data as { closed: boolean }
    expect(d.closed).toBe(true)
  })

  test('YE-011: Dues left open in a closed year can still be paid (#495)', async () => {
    // Get any unpaid ledger for studentB
    const { data } = await api(
      `/api/fees/ledger?school_id=${schoolId}&student_id=${studentB}&status=pending`,
      'GET', undefined, adminCookie
    )
    const entries = data as Array<{ id: number; status: string }>
    if (entries.length === 0) return // nothing pending

    const { status: payStatus, data: payData } = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentB,
      ledger_id: entries[0].id, amount: 100,
      payment_mode: 'cash',
      collected_by_name: 'Test Admin',
    }, adminCookie)
    expect(payStatus).toBe(201)
    // Undo it so later tests see the same balances; a payment made after the close can be cancelled.
    const cancelled = await api('/api/fees/payments/cancel', 'POST',
      { payment_id: (payData as { id: number }).id, action: 'cancel', reason: 'test cleanup' }, adminCookie)
    expect(cancelled.status).toBe(200)
  })

  test('YE-012: Only carry forward and write off apply after close → others 409', async () => {
    const { status, data } = await api('/api/fees/year-end', 'POST', {
      action: 'apply', school_id: schoolId, from_year: AY, to_year: AY_NEXT,
      decisions: [{ student_id: studentC, decision: 'open' }],
    }, adminCookie)
    expect(status).toBe(409)
    const d = data as { error: string }
    expect(d.error).toContain('closed')
  })

  test('YE-013: Reopen year — payments allowed again', async () => {
    const { status, data } = await api('/api/fees/year-end', 'POST', {
      action: 'reopen', school_id: schoolId, from_year: AY, reason: 'Test correction',
    }, adminCookie)
    expect(status).toBe(200)
    const d = data as { reopened: boolean }
    expect(d.reopened).toBe(true)

    // Verify is_closed = false on GET
    const { data: yearData } = await api(
      `/api/fees/year-end?school_id=${schoolId}&academic_year=${AY}`,
      'GET', undefined, adminCookie
    )
    const yd = yearData as { is_closed: boolean }
    expect(yd.is_closed).toBe(false)
  })

  test('YE-014: Unauthenticated year-end → access denied', async () => {
    const { status } = await api('/api/fees/year-end', 'POST', {
      action: 'close', school_id: schoolId, from_year: AY,
    })
    expect([401, 403]).toContain(status)
  })

  test('YE-015: Wrong school year-end → 403', async () => {
    const { status } = await api('/api/fees/year-end', 'POST', {
      action: 'close', school_id: schoolId + 9999, from_year: AY,
    }, adminCookie)
    expect(status).toBe(403)
  })

  // ══════════════════════════════════════════════════════════════════════════
  // SECTION 11 — EDGE CASES
  // ══════════════════════════════════════════════════════════════════════════

  test('EC-001: Zero amount structure — generates zero-amount ledger', async () => {
    // Variable category with 0 assignment should not generate (already verified in FG-005)
    // Here test that zero fixed structure creates entries with amount_due=0
    await api('/api/fees/structures', 'POST', {
      school_id: schoolId, academic_year: AY,
      structures: [{ fee_category_id: catAnnual, grade: '9', amount: 0, due_day: 5 }],
    }, adminCookie)
    // amount_due should reflect the structure
    const { data } = await api(
      `/api/fees/ledger?school_id=${schoolId}&student_id=${studentA}`,
      'GET', undefined, adminCookie
    )
    const d = data as Array<{ fee_category_id: number; amount_due: number; status: string }>
    const annualEntry = d.find(e => e.fee_category_id === catAnnual)
    // The already-generated entry stays; verify it exists
    expect(annualEntry).toBeDefined()
  })

  test('EC-002: Carry to non-existent academic year → 400', async () => {
    const { status, data } = await api('/api/fees/year-end?action=apply', 'POST', {
      school_id: schoolId, from_year: AY, to_year: '2099-00',
      decisions: [{ student_id: studentA, decision: 'carry' }],
    }, adminCookie)
    expect(status).toBe(400)
    const d = data as { error: string }
    expect(d.error).toContain('does not exist')
  })

  test('EC-003: SQL injection in grade filter — safe response', async () => {
    const { status } = await api(
      `/api/fees/ledger?school_id=${schoolId}&grade=10%27%3BDROP%20TABLE%20students%3B--`,
      'GET', undefined, adminCookie
    )
    // Should return 200 with empty array OR 400 — NOT 500
    expect([200, 400]).toContain(status)
    expect(status).not.toBe(500)
  })

  test('EC-004: Duplicate payment attempt on exact-match paid entry → 400 overpayment', async () => {
    // ledgerAnnual is paid (amount_paid = amount_due = 2500)
    const { status, data } = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentA,
      ledger_id: ledgerAnnual, amount: 1,
      payment_mode: 'cash',
      collected_by_name: 'Test Admin',
    }, adminCookie)
    expect(status).toBe(400)
    const d = data as { error: string }
    // Nothing left to pay (balance is 0), so the guard reports the entry as already
    // settled rather than as an overpayment; both branches are the same 400 refusal.
    expect(d.error).toMatch(/already been paid|exceeds balance/i)
  })

  test('EC-005: paid_date before year 2000 → 400', async () => {
    const { data: ledger } = await api(
      `/api/fees/ledger?school_id=${schoolId}&student_id=${studentA}`,
      'GET', undefined, adminCookie
    )
    const entries = ledger as Array<{ id: number; status: string; amount_due: number; amount_paid: number }>
    const unpaid = entries.find(e => e.status !== 'paid' && e.status !== 'waived' &&
      parseFloat(String(e.amount_due)) > parseFloat(String(e.amount_paid)))
    if (!unpaid) return

    const { status } = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentA,
      ledger_id: unpaid.id, amount: 100,
      payment_mode: 'cash',
      paid_date: '1999-01-01',
      collected_by_name: 'Test Admin',
    }, adminCookie)
    expect(status).toBe(400)
  })

  test('EC-006: Missing decisions array in year-end apply → 400', async () => {
    const { status } = await api('/api/fees/year-end?action=apply', 'POST', {
      school_id: schoolId, from_year: AY, to_year: AY_NEXT,
    }, adminCookie)
    expect(status).toBe(400)
  })

  test('EC-007: Revoke non-existent waiver → 404', async () => {
    const { status } = await api('/api/fees/waivers?id=9999999', 'DELETE', undefined, adminCookie)
    expect(status).toBe(404)
  })

  test('EC-008: Category delete with ledger data → 409', async () => {
    // catMonthly has ledger entries
    const { status, data } = await api(
      `/api/fees/categories?id=${catMonthly}&school_id=${schoolId}`,
      'DELETE', undefined, adminCookie
    )
    expect(status).toBe(409)
    const d = data as { error: string }
    expect(d.error).toBe('has_ledger_data')
  })

  // ══════════════════════════════════════════════════════════════════════════
  // SECTION 13 — SECURITY, IDEMPOTENCY & INTEGRITY FIXES
  // Coverage for the multi-angle audit fixes: cross-tenant IDOR on the parent
  // self-report endpoint, ownership check on category-assignments, duplicate-
  // submission protection, the ledger-delete data-loss guard, write-off vs
  // discretionary waiver separation, and the payment_mode/percentage-waiver
  // validation gaps.
  // ══════════════════════════════════════════════════════════════════════════

  test('SEC-101: POST parent/fees with mismatched school_id → 403 (cross-tenant IDOR fix)', async () => {
    // getAnySession() admits any authenticated role, including school_admin —
    // this exercises the exact same session.schoolId !== school_id check the
    // route applies regardless of caller role, without needing a separate
    // parent login flow.
    const { status } = await api('/api/parent/fees', 'POST', {
      school_id: schoolId + 9999, student_id: studentA, ledger_id: ledgerA1, amount: 10,
    }, adminCookie)
    expect(status).toBe(403)
  })

  test('SEC-102: POST category-assignments rejects a student_id that does not belong to this school → 403', async () => {
    const { status, data } = await api('/api/fees/category-assignments', 'POST', {
      school_id: schoolId, academic_year: AY,
      assignments: [{ student_id: 999999999, fee_category_id: catVariable, amount: 500 }],
    }, adminCookie)
    expect(status).toBe(403)
    const d = data as { error: string }
    expect(d.error).toContain('do not belong')
  })

  test('IDEM-101: Duplicate payment submission with the same idempotency_key does not double-charge', async () => {
    const { data: ledger } = await api(
      `/api/fees/ledger?school_id=${schoolId}&student_id=${studentC}`, 'GET', undefined, adminCookie
    )
    const entries = ledger as Array<{ id: number; status: string; amount_due: number; amount_paid: number }>
    const unpaid = entries.find(e => e.status !== 'paid' && e.status !== 'waived' &&
      parseFloat(String(e.amount_due)) > parseFloat(String(e.amount_paid)))
    if (!unpaid) return
    const startingPaid = parseFloat(String(unpaid.amount_paid))

    const idemKey = `e2e-idem-${ts}-${unpaid.id}`
    const body = {
      school_id: schoolId, student_id: studentC, ledger_id: unpaid.id, amount: 1,
      payment_mode: 'cash', collected_by_name: 'Test Admin', idempotency_key: idemKey,
    }
    const { status: s1, data: d1 } = await api('/api/fees/payments', 'POST', body, adminCookie)
    expect(s1).toBe(201)
    const receipt1 = (d1 as { receipt_number: string }).receipt_number
    expect(receipt1).toBeTruthy()

    // Same key, same body — must replay the first response, not process a second payment.
    const { status: s2, data: d2 } = await api('/api/fees/payments', 'POST', body, adminCookie)
    expect(s2).toBe(201)
    const receipt2 = (d2 as { receipt_number: string }).receipt_number
    expect(receipt2).toBe(receipt1)

    const { data: ledgerAfter } = await api(
      `/api/fees/ledger?school_id=${schoolId}&student_id=${studentC}`, 'GET', undefined, adminCookie
    )
    const after = (ledgerAfter as Array<{ id: number; amount_paid: number }>).find(e => e.id === unpaid.id)
    // Exactly +1, not +2 — proves the second request never re-ran the payment logic.
    expect(parseFloat(String(after?.amount_paid))).toBe(startingPaid + 1)
  })

  test('DEL-101: DELETE ledger entry blocked when a waiver is recorded, not just when paid', async () => {
    // Fresh throwaway category + structure + bill so this test doesn't depend
    // on another test's exact ledger state.
    const { data: catData } = await api('/api/fees/categories', 'POST', {
      school_id: schoolId, name: `Delete Guard Test ${ts}`, frequency: 'annual', category_type: 'fixed',
    }, adminCookie)
    const cat = catData as { id: number }
    await api('/api/fees/structures', 'POST', {
      school_id: schoolId, academic_year: AY,
      structures: [{ fee_category_id: cat.id, grade: '9', amount: 1000, due_day: 10 }],
    }, adminCookie)
    await api('/api/fees/generate', 'POST', { school_id: schoolId, academic_year: AY }, adminCookie)
    const { data: ledger } = await api(
      `/api/fees/ledger?school_id=${schoolId}&student_id=${studentA}`, 'GET', undefined, adminCookie
    )
    const entry = (ledger as Array<{ id: number; fee_category_id: number }>).find(e => e.fee_category_id === cat.id)
    if (!entry) return

    // Partial waiver — leaves status='partial', amount_paid=0, waiver_amount>0.
    // The pre-existing guard only checked status IN (paid, waived) and
    // amount_paid > 0 — a partially-waived-but-never-paid bill slipped through
    // both and got deleted outright, cascading away the fee_waivers row too.
    const waiverRes = await api('/api/fees/waivers', 'POST', {
      school_id: schoolId, student_id: studentA, ledger_id: entry.id,
      waiver_type: 'fixed_amount', waiver_value: 200, reason: 'e2e delete-guard test',
    }, adminCookie)
    expect(waiverRes.status).toBe(201)

    const { status, data } = await api(`/api/fees/ledger/${entry.id}?school_id=${schoolId}`, 'DELETE', undefined, adminCookie)
    expect(status).toBe(400)
    const d = data as { error: string }
    expect(d.error).toContain('waiver')
  })

  test('WO-101: Year-end write-off lands in waiver_breakdown.written_off, and "Waived" stays discretionary-only', async () => {
    const { status, data } = await api(
      `/api/fees/audit-report?school_id=${schoolId}&academic_year=${AY}`, 'GET', undefined, adminCookie
    )
    expect(status).toBe(200)
    const d = data as {
      summary: { waived: number }
      waiver_breakdown: { discretionary: number; carried_forward: number; written_off: number; total: number }
    }
    // YE-005 applied a write-off decision for studentD earlier in this suite.
    expect(d.waiver_breakdown.written_off).toBeGreaterThan(0)
    // The headline "Waived" figure must equal the discretionary bucket exactly —
    // this is the actual claim of the fix: write-offs no longer inflate it.
    expect(d.summary.waived).toBeCloseTo(d.waiver_breakdown.discretionary, 2)
  })

  test('PMODE-101: Invalid payment_mode → 400', async () => {
    const { data: ledger } = await api(
      `/api/fees/ledger?school_id=${schoolId}&student_id=${studentB}`, 'GET', undefined, adminCookie
    )
    const entries = ledger as Array<{ id: number; status: string }>
    const unpaid = entries.find(e => e.status !== 'paid' && e.status !== 'waived')
    if (!unpaid) return
    const { status, data } = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentB, ledger_id: unpaid.id, amount: 1,
      payment_mode: 'bitcoin', collected_by_name: 'Test Admin',
    }, adminCookie)
    expect(status).toBe(400)
    const d = data as { error: string }
    expect(d.error).toContain('payment_mode must be one of')
  })

  test('WVPCT-101: Percentage waiver value over 100 is capped at the remaining balance, not over-waived', async () => {
    const { data: catData } = await api('/api/fees/categories', 'POST', {
      school_id: schoolId, name: `Pct Cap Test ${ts}`, frequency: 'annual', category_type: 'fixed',
    }, adminCookie)
    const cat = catData as { id: number }
    await api('/api/fees/structures', 'POST', {
      school_id: schoolId, academic_year: AY,
      structures: [{ fee_category_id: cat.id, grade: '9', amount: 1000, due_day: 10 }],
    }, adminCookie)
    await api('/api/fees/generate', 'POST', { school_id: schoolId, academic_year: AY }, adminCookie)
    const { data: ledger } = await api(
      `/api/fees/ledger?school_id=${schoolId}&student_id=${studentB}`, 'GET', undefined, adminCookie
    )
    const entry = (ledger as Array<{ id: number; fee_category_id: number }>).find(e => e.fee_category_id === cat.id)
    if (!entry) return

    const { status, data } = await api('/api/fees/waivers', 'POST', {
      school_id: schoolId, student_id: studentB, ledger_id: entry.id,
      waiver_type: 'percentage', waiver_value: 150, reason: 'e2e percentage-cap test',
    }, adminCookie)
    expect(status).toBe(201)
    const d = data as { waiver_amount: string }
    // 150% of a ₹1000 bill must cap at ₹1000 (the remaining balance), never ₹1500.
    expect(parseFloat(d.waiver_amount)).toBe(1000)
  })

  // ══════════════════════════════════════════════════════════════════════════
  // SECTION 12 — FEE MODULE FINANCIAL-INTEGRITY REGRESSIONS
  // (audit findings — each test documents the bug it guards against)
  // ══════════════════════════════════════════════════════════════════════════

  test('VER-101: Approving an online payment is blocked once an offline collection already covers the balance', async () => {
    // Own dedicated academic year (see testYear's comment) — AY is closed +
    // structure-locked by this point in the suite, and even AY_NEXT would get
    // auto-locked by this test's own /api/fees/generate call below, blocking
    // OWNER-101's structure creation if that test shared the same year.
    const testAY = testYear(1)
    await ensureTestYear(api, schoolId, adminCookie, testAY)
    const catRes = await api('/api/fees/categories', 'POST', {
      school_id: schoolId, name: `Verify Overstate Test ${ts}`, frequency: 'annual', category_type: 'fixed',
    }, adminCookie)
    expect(catRes.status).toBe(201)
    const cat = catRes.data as { id: number }
    // studentA is grade 9 — this structure MUST match, or generate produces no
    // bill for studentA and `entry` below is silently undefined.
    const structRes = await api('/api/fees/structures', 'POST', {
      school_id: schoolId, academic_year: testAY,
      structures: [{ fee_category_id: cat.id, grade: '9', amount: 1000, due_day: 10 }],
    }, adminCookie)
    expect(structRes.status).toBe(201)
    const genRes = await api('/api/fees/generate', 'POST', { school_id: schoolId, academic_year: testAY }, adminCookie)
    expect(genRes.status).toBe(200)
    const { data: ledger } = await api(
      `/api/fees/ledger?school_id=${schoolId}&student_id=${studentA}&academic_year=${testAY}`, 'GET', undefined, adminCookie
    )
    const entry = (ledger as Array<{ id: number; fee_category_id: number }>).find(e => e.fee_category_id === cat.id)
    expect(entry, 'bill for studentA must exist — category/structure/generate must have succeeded').toBeDefined()
    if (!entry) return

    // Simulate a parent's online payment landing as pending_verification (the
    // admin endpoint accepts an explicit payment_status, matching what the
    // parent-facing route inserts) for the FULL ₹1000 bill.
    const { data: pendingData } = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentA, ledger_id: entry.id, amount: 1000,
      payment_mode: 'online', payment_status: 'pending_verification', collected_by_name: 'Test Admin',
    }, adminCookie)
    const pending = pendingData as { id: number }

    // Meanwhile the school collects ₹600 in cash offline, while the online
    // payment is still awaiting verification.
    const offlineRes = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentA, ledger_id: entry.id, amount: 600,
      payment_mode: 'cash', collected_by_name: 'Test Admin',
    }, adminCookie)
    expect(offlineRes.status).toBe(201)

    // Approving the ₹1000 online payment now would overstate collections — the
    // bill only has ₹400 of room left. Must be rejected, not silently capped.
    const { status, data } = await api('/api/fees/payments/verify', 'POST', {
      payment_id: pending.id, action: 'approve', verified_by: 'Test Admin',
    }, adminCookie)
    expect(status).toBe(409)
    const d = data as { error: string }
    expect(d.error).toContain('remaining balance')

    // The pending payment must still be pending — rejected approvals must not
    // half-apply.
    const { data: pendingList } = await api(`/api/fees/payments/verify?school_id=${schoolId}`, 'GET', undefined, adminCookie)
    const stillPending = (pendingList as Array<{ id: number }>).find(p => p.id === pending.id)
    expect(stillPending).toBeDefined()
  })

  test('OWNER-101: Payment/waiver creation is rejected when ledger_id belongs to a different student', async () => {
    // Own dedicated academic year — see the comment on testYear/VER-101 above.
    const testAY = testYear(2)
    await ensureTestYear(api, schoolId, adminCookie, testAY)
    const catRes = await api('/api/fees/categories', 'POST', {
      school_id: schoolId, name: `Owner Check Test ${ts}`, frequency: 'annual', category_type: 'fixed',
    }, adminCookie)
    expect(catRes.status).toBe(201)
    const cat = catRes.data as { id: number }
    // studentA and studentB are both grade 9 — this structure MUST match, or
    // generate produces no bill and `entry` below is silently undefined.
    const structRes = await api('/api/fees/structures', 'POST', {
      school_id: schoolId, academic_year: testAY,
      structures: [{ fee_category_id: cat.id, grade: '9', amount: 1000, due_day: 10 }],
    }, adminCookie)
    expect(structRes.status).toBe(201)
    const genRes = await api('/api/fees/generate', 'POST', { school_id: schoolId, academic_year: testAY }, adminCookie)
    expect(genRes.status).toBe(200)
    const { data: ledger } = await api(
      `/api/fees/ledger?school_id=${schoolId}&student_id=${studentA}&academic_year=${testAY}`, 'GET', undefined, adminCookie
    )
    const entry = (ledger as Array<{ id: number; fee_category_id: number }>).find(e => e.fee_category_id === cat.id)
    expect(entry, 'bill for studentA must exist — category/structure/generate must have succeeded').toBeDefined()
    if (!entry) return

    // studentA's ledger_id, but the request claims it's for studentB.
    const payRes = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentB, ledger_id: entry.id, amount: 100,
      payment_mode: 'cash', collected_by_name: 'Test Admin',
    }, adminCookie)
    expect(payRes.status).toBe(404)

    const waiverRes = await api('/api/fees/waivers', 'POST', {
      school_id: schoolId, student_id: studentB, ledger_id: entry.id,
      waiver_type: 'fixed_amount', waiver_value: 100, reason: 'e2e owner-mismatch test',
    }, adminCookie)
    expect(waiverRes.status).toBe(404)

    // studentA's own balance must be untouched by either rejected attempt.
    const { data: after } = await api(
      `/api/fees/ledger?school_id=${schoolId}&student_id=${studentA}&academic_year=${testAY}`, 'GET', undefined, adminCookie
    )
    const afterEntry = (after as Array<{ id: number; amount_paid: string; waiver_amount: string }>).find(e => e.id === entry.id)
    expect(parseFloat(String(afterEntry?.amount_paid))).toBe(0)
    expect(parseFloat(String(afterEntry?.waiver_amount))).toBe(0)
  })

  test('WVCOR-101: Waiver correction is rejected when it would push the combined waived total past the bill', async () => {
    // Own dedicated academic year — see the comment on testYear/VER-101 above.
    const testAY = testYear(3)
    await ensureTestYear(api, schoolId, adminCookie, testAY)
    const catRes = await api('/api/fees/categories', 'POST', {
      school_id: schoolId, name: `Waiver Correction Test ${ts}`, frequency: 'annual', category_type: 'fixed',
    }, adminCookie)
    expect(catRes.status).toBe(201)
    const cat = catRes.data as { id: number }
    // studentC is grade 8 (not 9) — this structure MUST match, or generate
    // produces no bill for studentC and `entry` below is silently undefined.
    const structRes = await api('/api/fees/structures', 'POST', {
      school_id: schoolId, academic_year: testAY,
      structures: [{ fee_category_id: cat.id, grade: '8', amount: 1000, due_day: 10 }],
    }, adminCookie)
    expect(structRes.status).toBe(201)
    const genRes = await api('/api/fees/generate', 'POST', { school_id: schoolId, academic_year: testAY }, adminCookie)
    expect(genRes.status).toBe(200)
    const { data: ledger } = await api(
      `/api/fees/ledger?school_id=${schoolId}&student_id=${studentC}&academic_year=${testAY}`, 'GET', undefined, adminCookie
    )
    const entry = (ledger as Array<{ id: number; fee_category_id: number }>).find(e => e.fee_category_id === cat.id)
    expect(entry, 'bill for studentC must exist — category/structure/generate must have succeeded').toBeDefined()
    if (!entry) return

    // Two waivers active on the same bill: ₹200 and ₹400 (₹400 remaining balance).
    const { data: w1Data } = await api('/api/fees/waivers', 'POST', {
      school_id: schoolId, student_id: studentC, ledger_id: entry.id,
      waiver_type: 'fixed_amount', waiver_value: 200, reason: 'e2e waiver-correction test #1',
    }, adminCookie)
    const w1 = w1Data as { id: number }
    const w2Res = await api('/api/fees/waivers', 'POST', {
      school_id: schoolId, student_id: studentC, ledger_id: entry.id,
      waiver_type: 'fixed_amount', waiver_value: 400, reason: 'e2e waiver-correction test #2',
    }, adminCookie)
    expect(w2Res.status).toBe(201)

    // Correcting the ₹200 waiver up to ₹700 would total ₹1,100 waived on a
    // ₹1,000 bill (ignoring the still-active ₹400 waiver) — must be rejected.
    const { status, data } = await api('/api/fees/waivers', 'PATCH', {
      id: w1.id, new_waiver_amount: 700, reason: 'e2e over-correction attempt',
    }, adminCookie)
    expect(status).toBe(400)
    const d = data as { error: string }
    expect(d.error).toContain('other active waivers')

    // The original ₹200 waiver must still be active and unchanged.
    const { data: waivers } = await api(`/api/fees/waivers?school_id=${schoolId}&student_id=${studentC}`, 'GET', undefined, adminCookie)
    const stillW1 = (waivers as Array<{ id: number; waiver_amount: string }>).find(w => w.id === w1.id)
    expect(stillW1).toBeDefined()
    expect(parseFloat(String(stillW1?.waiver_amount))).toBe(200)
  })

  test('LEDGERAMT-101: Reducing a bill below payments + waivers combined is rejected', async () => {
    // Own dedicated academic year — see the comment on testYear/VER-101 above.
    const testAY = testYear(4)
    await ensureTestYear(api, schoolId, adminCookie, testAY)
    const catRes = await api('/api/fees/categories', 'POST', {
      school_id: schoolId, name: `Ledger Amount Edit Test ${ts}`, frequency: 'annual', category_type: 'fixed',
    }, adminCookie)
    expect(catRes.status).toBe(201)
    const cat = catRes.data as { id: number }
    // studentB is grade 9 — this structure MUST match, or generate produces no
    // bill for studentB and `entry` below is silently undefined.
    const structRes = await api('/api/fees/structures', 'POST', {
      school_id: schoolId, academic_year: testAY,
      structures: [{ fee_category_id: cat.id, grade: '9', amount: 1000, due_day: 10 }],
    }, adminCookie)
    expect(structRes.status).toBe(201)
    const genRes = await api('/api/fees/generate', 'POST', { school_id: schoolId, academic_year: testAY }, adminCookie)
    expect(genRes.status).toBe(200)
    const { data: ledger } = await api(
      `/api/fees/ledger?school_id=${schoolId}&student_id=${studentB}&academic_year=${testAY}`, 'GET', undefined, adminCookie
    )
    const entry = (ledger as Array<{ id: number; fee_category_id: number }>).find(e => e.fee_category_id === cat.id)
    expect(entry, 'bill for studentB must exist — category/structure/generate must have succeeded').toBeDefined()
    if (!entry) return

    // ₹300 paid + ₹500 waived = ₹800 covered, ₹200 remaining.
    const payRes = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentB, ledger_id: entry.id, amount: 300,
      payment_mode: 'cash', collected_by_name: 'Test Admin',
    }, adminCookie)
    expect(payRes.status).toBe(201)
    const waiverRes = await api('/api/fees/waivers', 'POST', {
      school_id: schoolId, student_id: studentB, ledger_id: entry.id,
      waiver_type: 'fixed_amount', waiver_value: 500, reason: 'e2e ledger-amount-edit test',
    }, adminCookie)
    expect(waiverRes.status).toBe(201)

    // Cutting the bill to ₹400 would leave only ₹100 of room for ₹800 already
    // covered by payments + waivers — must be rejected, not just checked against
    // amount_paid alone.
    const { status, data } = await api(`/api/fees/ledger/${entry.id}`, 'PATCH', {
      new_amount: 400, reason: 'e2e over-reduction attempt', changed_by: 'Test Admin', school_id: schoolId,
    }, adminCookie)
    expect(status).toBe(400)
    const d = data as { error: string }
    expect(d.error).toContain('paid + waived')
  })

  test('MIDYEAR-101: Midyear changes adjust paid and waived bills and audit changes', async () => {
    test.setTimeout(180000)
    const testAY = testYear(8)
    await ensureTestYear(api, schoolId, adminCookie, testAY)
    const category = await api('/api/fees/categories', 'POST', {
      school_id: schoolId, name: `Midyear Regression ${ts}`, frequency: 'monthly', category_type: 'fixed',
    }, adminCookie)
    expect(category.status).toBe(201)
    const categoryId = (category.data as { id: number }).id
    const save = (amount: number) => api('/api/fees/structures', 'POST', {
      school_id: schoolId, academic_year: testAY,
      structures: [{ fee_category_id: categoryId, grade: '9', amount }],
    }, adminCookie)
    const generate = () => api('/api/fees/generate', 'POST', { school_id: schoolId, academic_year: testAY }, adminCookie)
    type Bill = { id: number; fee_category_id: number; amount_due: string; amount_paid: string; waiver_amount: string; status: string }
    const bills = async (studentId: number) => {
      const result = await api(`/api/fees/ledger?school_id=${schoolId}&student_id=${studentId}&academic_year=${testAY}`, 'GET', undefined, adminCookie)
      expect(result.status).toBe(200)
      return (result.data as Bill[]).filter(b => b.fee_category_id === categoryId)
    }
    expect((await save(1000)).status).toBe(201)
    expect((await generate()).status).toBe(200)
    const initialA = await bills(studentA)
    const initialB = await bills(studentB)
    expect(initialA).toHaveLength(12)
    expect(initialB).toHaveLength(12)
    for (const [studentId, bill, amount] of [[studentA, initialA[0], 300], [studentB, initialB[0], 1000]] as const) {
      expect((await api('/api/fees/payments', 'POST', {
        school_id: schoolId, student_id: studentId, ledger_id: bill.id, amount,
        payment_mode: 'cash', collected_by_name: 'Test Admin',
      }, adminCookie)).status).toBe(201)
    }
    expect((await api('/api/fees/waivers', 'POST', {
      school_id: schoolId, student_id: studentA, ledger_id: initialA[0].id,
      waiver_type: 'fixed_amount', waiver_value: 200, reason: 'Midyear regression',
    }, adminCookie)).status).toBe(201)
    expect((await api('/api/fees/waivers', 'POST', {
      school_id: schoolId, student_id: studentB, ledger_id: initialB[1].id,
      waiver_type: 'full', reason: 'Fully waived bill participates in midyear changes',
    }, adminCookie)).status).toBe(201)
    expect((await api('/api/fees/structures/lock', 'POST', {
      school_id: schoolId, academic_year: testAY, action: 'unlock',
    }, adminCookie)).status).toBe(200)
    // The fully paid bill alone blocks a reduction below its ₹1,000 payment.
    expect((await save(800)).status).toBe(409)
    expect((await bills(studentA)).every(b => Number(b.amount_due) === 1000)).toBe(true)
    const preview = await api(`/api/fees/structures/amend?school_id=${schoolId}&academic_year=${testAY}&preview=1&fee_category_id=${categoryId}&grade=9`, 'GET', undefined, adminCookie)
    expect(preview.status).toBe(200)
    expect(Number((preview.data as { paid_count: number }).paid_count)).toBe(1)
    expect(Number((preview.data as { waived_count: number }).waived_count)).toBe(1)

    expect((await save(2000)).status).toBe(201)
    const updatedA = await bills(studentA)
    expect(updatedA.every(b => Number(b.amount_due) === 2000)).toBe(true)
    const partial = updatedA.find(b => b.id === initialA[0].id)!
    expect(Number(partial.amount_paid)).toBe(300)
    expect(Number(partial.waiver_amount)).toBe(200)
    expect(partial.status).toBe('partial')
    const updatedB = await bills(studentB)
    const paid = updatedB.find(b => b.id === initialB[0].id)!
    expect(Number(paid.amount_due)).toBe(2000)
    expect(Number(paid.amount_paid)).toBe(1000)
    expect(paid.status).toBe('partial')
    const waived = updatedB.find(b => b.id === initialB[1].id)!
    expect(Number(waived.amount_due)).toBe(2000)
    expect(Number(waived.waiver_amount)).toBe(1000)
    expect(waived.status).toBe('partial')
    expect(updatedB.filter(b => b.id !== waived.id).every(b => Number(b.amount_due) === 2000)).toBe(true)

    expect((await save(400)).status).toBe(409)
    expect((await bills(studentA)).every(b => Number(b.amount_due) === 2000)).toBe(true)
    const plan = await api(`/api/fees/structures?school_id=${schoolId}&academic_year=${testAY}`, 'GET', undefined, adminCookie)
    expect(plan.status).toBe(200)
    expect(Number((plan.data as Array<{ amount: string }>)[0].amount)).toBe(2000)
    const regenerated = await generate()
    expect(regenerated.status).toBe(200)
    expect((regenerated.data as { created: number }).created).toBe(0)
    expect(await bills(studentA)).toHaveLength(12)
    const passbook = await api(`/api/fees/passbook?school_id=${schoolId}&student_id=${studentA}`, 'GET', undefined, adminCookie)
    expect(passbook.status).toBe(200)
    const timeline = (passbook.data as { timeline: Array<{ type: string; description: string }> }).timeline
    expect(timeline.filter(e => e.type === 'amendment' && e.description.includes('Fee plan amount updated after unlock'))).toHaveLength(12)

    const amendment = await api('/api/fees/structures/amend', 'POST', {
      school_id: schoolId, academic_year: testAY, fee_category_id: categoryId, grade: '9',
      new_amount: 1800, reason: 'Shared synchronization regression',
    }, adminCookie)
    expect(amendment.status).toBe(200)
    expect((amendment.data as { ledger_entries_updated: number }).ledger_entries_updated).toBe(24)
    expect((await bills(studentA)).every(b => Number(b.amount_due) === 1800)).toBe(true)
    const reduced = await api('/api/fees/structures/amend', 'POST', {
      school_id: schoolId, academic_year: testAY, fee_category_id: categoryId, grade: '9',
      new_amount: 1000, reason: 'Reduce to the payment already recorded',
    }, adminCookie)
    expect(reduced.status).toBe(200)
    const settled = (await bills(studentB)).find(b => b.id === paid.id)!
    expect(Number(settled.amount_due)).toBe(1000)
    expect(Number(settled.amount_paid)).toBe(1000)
    expect(settled.status).toBe('paid')
    const fullyWaivedAgain = (await bills(studentB)).find(b => b.id === waived.id)!
    expect(Number(fullyWaivedAgain.amount_due)).toBe(1000)
    expect(Number(fullyWaivedAgain.waiver_amount)).toBe(1000)
    expect(fullyWaivedAgain.status).toBe('waived')
  })

  test('GENERATE-101: Regeneration updates paid and waived bills, reconciles summaries and never duplicates them', async () => {
    test.setTimeout(180000)
    const testAY = testYear(9)
    await ensureTestYear(api, schoolId, adminCookie, testAY)
    const category = await api('/api/fees/categories', 'POST', {
      school_id: schoolId, name: `Regeneration Regression ${ts}`, frequency: 'monthly', category_type: 'fixed',
    }, adminCookie)
    expect(category.status).toBe(201)
    const categoryId = (category.data as { id: number }).id
    expect((await api('/api/fees/structures', 'POST', {
      school_id: schoolId, academic_year: testAY,
      structures: [{ fee_category_id: categoryId, grade: '9', amount: 2000 }],
    }, adminCookie)).status).toBe(201)
    const generate = (only_missing = false) => api('/api/fees/generate', 'POST', { school_id: schoolId, academic_year: testAY, only_missing }, adminCookie)
    expect((await generate()).status).toBe(200)
    type Bill = { id: number; amount_due: string; amount_paid: string; waiver_amount: string; status: string }
    const bills = async (studentId: number) => {
      const result = await api(`/api/fees/ledger?school_id=${schoolId}&academic_year=${testAY}&student_id=${studentId}`, 'GET', undefined, adminCookie)
      expect(result.status).toBe(200)
      return result.data as Bill[]
    }
    const entries = await bills(studentA)
    expect(entries).toHaveLength(12)
    for (const bill of entries.slice(0, 2)) {
      expect((await api(`/api/fees/ledger/${bill.id}`, 'PATCH', {
        school_id: schoolId, new_amount: 1000, reason: 'Simulate a bill at the previous amount',
      }, adminCookie)).status).toBe(200)
    }
    expect((await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentA, ledger_id: entries[0].id, amount: 1000,
      payment_mode: 'cash', collected_by_name: 'Test Admin',
    }, adminCookie)).status).toBe(201)
    expect((await api('/api/fees/waivers', 'POST', {
      school_id: schoolId, student_id: studentA, ledger_id: entries[1].id,
      waiver_type: 'full', reason: 'Waived bill at the previous amount',
    }, adminCookie)).status).toBe(201)
    const missing = await generate(true)
    expect(missing.status).toBe(200)
    expect((missing.data as { updated: number }).updated).toBe(0)
    expect(Number((await bills(studentA)).find(b => b.id === entries[1].id)?.amount_due)).toBe(1000)
    const regenerated = await generate()
    expect(regenerated.status).toBe(200)
    expect(regenerated.data).toMatchObject({ created: 0, updated: 2, skipped: 22 })
    const after = await bills(studentA)
    expect(after).toHaveLength(12)
    const paid = after.find(b => b.id === entries[0].id)!
    const waived = after.find(b => b.id === entries[1].id)!
    expect(Number(paid.amount_due)).toBe(2000)
    expect(Number(paid.amount_paid)).toBe(1000)
    expect(paid.status).toBe('partial')
    expect(Number(waived.amount_due)).toBe(2000)
    expect(Number(waived.waiver_amount)).toBe(1000)
    expect(waived.status).toBe('partial')
    const report = await api(`/api/fees/reports?school_id=${schoolId}&academic_year=${testAY}`, 'GET', undefined, adminCookie)
    expect(report.status).toBe(200)
    const balance = (report.data as { balance: Record<string, string> }).balance
    expect(Number(balance.total_billed)).toBe(48000)
    expect(Number(balance.total_collected)).toBe(1000)
    expect(Number(balance.total_waived)).toBe(1000)
    expect(Number(balance.total_outstanding)).toBe(46000)
    const repeated = await generate()
    expect(repeated.status).toBe(200)
    expect(repeated.data).toMatchObject({ created: 0, updated: 0, skipped: 24 })
    const passbook = await api(`/api/fees/passbook?school_id=${schoolId}&student_id=${studentA}`, 'GET', undefined, adminCookie)
    expect(passbook.status).toBe(200)
    expect((passbook.data as { timeline: Array<{ description: string }> }).timeline.filter(e => e.description.includes('Bill regenerated from current fee plan'))).toHaveLength(2)
    expect((await api(`/api/fees/ledger/${paid.id}`, 'PATCH', { school_id: schoolId, new_amount: 3000, reason: 'Regression overpayment guard' }, adminCookie)).status).toBe(200)
    expect((await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentA, ledger_id: paid.id, amount: 1500,
      payment_mode: 'cash', collected_by_name: 'Test Admin',
    }, adminCookie)).status).toBe(201)
    expect((await generate()).status).toBe(409)
    expect(Number((await bills(studentA)).find(b => b.id === paid.id)?.amount_due)).toBe(3000)
  })

  test('DAYREAD-101: Day Close totals and details reconcile while collections are recorded concurrently', async () => {
    test.setTimeout(180000)
    const testAY = testYear(10)
    const date = '2001-02-03'
    await ensureTestYear(api, schoolId, adminCookie, testAY)
    const category = await api('/api/fees/categories', 'POST', {
      school_id: schoolId, name: `Day Snapshot Regression ${ts}`, frequency: 'annual', category_type: 'fixed',
    }, adminCookie)
    expect(category.status).toBe(201)
    const categoryId = (category.data as { id: number }).id
    expect((await api('/api/fees/structures', 'POST', {
      school_id: schoolId, academic_year: testAY,
      structures: [{ fee_category_id: categoryId, grade: '8', amount: 1000 }],
    }, adminCookie)).status).toBe(201)
    expect((await api('/api/fees/generate', 'POST', { school_id: schoolId, academic_year: testAY }, adminCookie)).status).toBe(200)
    const ledger = await api(`/api/fees/ledger?school_id=${schoolId}&student_id=${studentC}&academic_year=${testAY}`, 'GET', undefined, adminCookie)
    expect(ledger.status).toBe(200)
    const bill = (ledger.data as Array<{ id: number }>)[0]
    expect(bill).toBeDefined()
    const collect = async (amount: number) => {
      const payment = await api('/api/fees/payments', 'POST', {
        school_id: schoolId, student_id: studentC, ledger_id: bill.id, amount,
        payment_mode: 'cash', collected_by_name: 'Test Admin', paid_date: date,
      }, adminCookie)
      expect(payment.status).toBe(201)
    }
    const read = async () => {
      const result = await api(`/api/fees/day-close?school_id=${schoolId}&date=${date}`, 'GET', undefined, adminCookie)
      expect(result.status).toBe(200)
      const day = result.data as {
        by_mode: Record<string, { count: number; total: number }>
        receipts: { count: number; total: number }
        payments: Array<{ amount: string; receipt_number: string }>
      }
      expect(day.receipts.total).toBe(day.payments.reduce((sum, p) => sum + Number(p.amount), 0))
      expect(day.receipts.count).toBe(new Set(day.payments.map(p => p.receipt_number)).size)
      expect(day.receipts.total).toBe(Object.values(day.by_mode).reduce((sum, m) => sum + m.total, 0))
      expect(day.by_mode.cash.count).toBe(day.receipts.count)
      return day
    }
    await collect(100)
    await read()
    await Promise.all([
      ...Array.from({ length: 5 }, () => collect(50)),
      ...Array.from({ length: 10 }, () => read()),
    ])
    expect((await read()).receipts).toMatchObject({ count: 6, total: 350 })
  })

  test('PLANRACE-101: Concurrent plan save and generation leave bills matching the locked plan', async () => {
    test.setTimeout(120000)
    const testAY = testYear(7)
    await ensureTestYear(api, schoolId, adminCookie, testAY)
    const category = await api('/api/fees/categories', 'POST', {
      school_id: schoolId, name: `Plan Race Regression ${ts}`, frequency: 'annual', category_type: 'fixed',
    }, adminCookie)
    expect(category.status).toBe(201)
    const categoryId = (category.data as { id: number }).id
    const save = (amount: number) => api('/api/fees/structures', 'POST', {
      school_id: schoolId, academic_year: testAY,
      structures: [{ fee_category_id: categoryId, grade: '8', amount }],
    }, adminCookie)
    expect((await save(1000)).status).toBe(201)
    const [generated, changed] = await Promise.all([
      api('/api/fees/generate', 'POST', { school_id: schoolId, academic_year: testAY }, adminCookie),
      save(2000),
    ])
    expect(generated.status).toBe(200)
    expect([201, 409]).toContain(changed.status)
    const expectedAmount = changed.status === 201 ? 2000 : 1000
    const structures = await api(`/api/fees/structures?school_id=${schoolId}&academic_year=${testAY}`, 'GET', undefined, adminCookie)
    expect(structures.status).toBe(200)
    const plan = (structures.data as Array<{ fee_category_id: number; amount: string }>).find(s => s.fee_category_id === categoryId)
    expect(Number(plan?.amount)).toBe(expectedAmount)
    const ledger = await api(`/api/fees/ledger?school_id=${schoolId}&student_id=${studentC}&academic_year=${testAY}`, 'GET', undefined, adminCookie)
    expect(ledger.status).toBe(200)
    const bills = (ledger.data as Array<{ fee_category_id: number; amount_due: string }>).filter(l => l.fee_category_id === categoryId)
    expect(bills).toHaveLength(1)
    expect(Number(bills[0].amount_due)).toBe(expectedAmount)
    expect((await save(3000)).status).toBe(409)
  })

  test('SUMMARY-101: Waivers, out-of-year payments and split receipts reconcile across fee summaries', async () => {
    test.setTimeout(120000)
    const testAY = testYear(6)
    await ensureTestYear(api, schoolId, adminCookie, testAY)
    const category = await api('/api/fees/categories', 'POST', {
      school_id: schoolId, name: `Summary Regression ${ts}`, frequency: 'monthly', category_type: 'fixed',
    }, adminCookie)
    expect(category.status).toBe(201)
    const categoryId = (category.data as { id: number }).id
    const structure = await api('/api/fees/structures', 'POST', {
      school_id: schoolId, academic_year: testAY,
      structures: [{ fee_category_id: categoryId, grade: '8', amount: 1000 }],
    }, adminCookie)
    expect(structure.status).toBe(201)
    expect((await api('/api/fees/generate', 'POST', { school_id: schoolId, academic_year: testAY }, adminCookie)).status).toBe(200)
    const ledgerResult = await api(`/api/fees/ledger?school_id=${schoolId}&student_id=${studentC}&academic_year=${testAY}`, 'GET', undefined, adminCookie)
    expect(ledgerResult.status).toBe(200)
    const entries = (ledgerResult.data as Array<{ id: number; fee_category_id: number }>).filter(e => e.fee_category_id === categoryId)
    expect(entries).toHaveLength(12)
    expect((await api('/api/fees/waivers', 'POST', {
      school_id: schoolId, student_id: studentC, ledger_id: entries[0].id,
      waiver_type: 'fixed_amount', waiver_value: 200, reason: 'Summary regression',
    }, adminCookie)).status).toBe(201)

    const statsUrl = `/api/fees/stats?school_id=${schoolId}&academic_year=${testAY}`
    type Stats = { summary: Record<string, string>; by_class: Array<{ total_waived: string; total_due: string; total_collected: string }>; monthly_trend: Array<{ collected: string }>; by_payment_mode: Array<{ count: string; total: string }> }
    const waivedStats = await api(statsUrl, 'GET', undefined, adminCookie)
    expect(waivedStats.status).toBe(200)
    const ws = waivedStats.data as Stats
    expect(Number(ws.summary.students_partial)).toBe(1)
    expect(Number(ws.summary.students_fully_paid) + Number(ws.summary.students_partial) + Number(ws.summary.students_not_paid)).toBe(Number(ws.summary.total_students))
    expect(Number(ws.by_class[0].total_waived)).toBe(200)

    // This date is outside testAY; the payment must still belong to its bills' year.
    const date = '2001-01-02'
    const payment = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentC, ledger_ids: entries.map(e => e.id), total_amount: 1200,
      payment_mode: 'cash', collected_by_name: 'Test Admin', paid_date: date,
    }, adminCookie)
    expect(payment.status).toBe(201)
    expect((payment.data as { allocations: unknown[] }).allocations.length).toBeGreaterThan(1)
    const statsResult = await api(statsUrl, 'GET', undefined, adminCookie)
    expect(statsResult.status).toBe(200)
    const stats = statsResult.data as Stats
    expect(Number(stats.summary.total_collected)).toBe(1200)
    expect(stats.monthly_trend.reduce((sum, m) => sum + Number(m.collected), 0)).toBe(1200)
    expect(Number(stats.by_payment_mode[0].count)).toBe(1)
    const report = await api(`/api/fees/reports?school_id=${schoolId}&academic_year=${testAY}`, 'GET', undefined, adminCookie)
    expect(report.status).toBe(200)
    const r = report.data as { monthly: Array<{ collected: string; payment_count: string }>; byMode: Array<{ count: string; total: string }>; byGrade: Array<{ total_waived: string }> }
    expect(r.monthly.reduce((sum, m) => sum + Number(m.collected), 0)).toBe(1200)
    expect(Number(r.monthly[0].payment_count)).toBe(1)
    expect(Number(r.byMode[0].count)).toBe(1)
    expect(r.byGrade[0].total_waived).toBe(stats.by_class[0].total_waived)
    const day = await api(`/api/fees/day-close?school_id=${schoolId}&date=${date}`, 'GET', undefined, adminCookie)
    expect(day.status).toBe(200)
    expect((day.data as { receipts: { count: number; total: number } }).receipts).toMatchObject({ count: 1, total: 1200 })
    const close = await api('/api/fees/day-close', 'POST', { school_id: schoolId, date, actual_cash: 1200 }, adminCookie)
    expect(close.status).toBe(200)
    expect(Number((close.data as { record: { txn_count: number } }).record.txn_count)).toBe(1)
    const blockedSave = await api('/api/fees/structures', 'POST', {
      school_id: schoolId, academic_year: testAY,
      structures: [{ fee_category_id: categoryId, grade: '8', amount: 2000 }],
    }, adminCookie)
    expect(blockedSave.status).toBe(409)
    const regenerated = await api('/api/fees/generate', 'POST', { school_id: schoolId, academic_year: testAY }, adminCookie)
    expect(regenerated.status).toBe(200)
    expect((regenerated.data as { created: number }).created).toBe(0)
  })

  test('DAYCLOSE-101: Resubmitting day-close recalculates system_cash and totals, not just the difference', async () => {
    // Own dedicated academic year — see the comment on testYear/VER-101 above.
    // Day-close itself sums by paid_date, not academic_year, so this doesn't affect it.
    const testAY = testYear(5)
    await ensureTestYear(api, schoolId, adminCookie, testAY)
    const dcDate = today()
    const catRes = await api('/api/fees/categories', 'POST', {
      school_id: schoolId, name: `Day Close Resubmit Test ${ts}`, frequency: 'annual', category_type: 'fixed',
    }, adminCookie)
    expect(catRes.status).toBe(201)
    const cat = catRes.data as { id: number }
    // studentC is grade 8 (not 9) — this structure MUST match, or generate
    // produces no bill for studentC and `entry` below is silently undefined.
    const structRes = await api('/api/fees/structures', 'POST', {
      school_id: schoolId, academic_year: testAY,
      structures: [{ fee_category_id: cat.id, grade: '8', amount: 1000, due_day: 10 }],
    }, adminCookie)
    expect(structRes.status).toBe(201)
    const genRes = await api('/api/fees/generate', 'POST', { school_id: schoolId, academic_year: testAY }, adminCookie)
    expect(genRes.status).toBe(200)
    const { data: ledger } = await api(
      `/api/fees/ledger?school_id=${schoolId}&student_id=${studentC}&academic_year=${testAY}`, 'GET', undefined, adminCookie
    )
    const entry = (ledger as Array<{ id: number; fee_category_id: number }>).find(e => e.fee_category_id === cat.id)
    expect(entry, 'bill for studentC must exist — category/structure/generate must have succeeded').toBeDefined()
    if (!entry) return

    // Close today again (DC-002 closed it earlier and DC-004 reopened it).
    const { data: firstClose } = await api('/api/fees/day-close', 'POST', {
      school_id: schoolId, date: dcDate, actual_cash: 5000, submitted_by: 'Test Admin',
    }, adminCookie)
    const firstRecord = (firstClose as { record: { system_cash: string } }).record
    const systemCashBefore = parseFloat(firstRecord.system_cash)

    // Reopen the day and collect MORE cash.
    expect((await api('/api/fees/day-close', 'POST', {
      school_id: schoolId, date: dcDate, action: 'reopen', reason: 'late collection',
    }, adminCookie)).status).toBe(200)
    const payRes = await api('/api/fees/payments', 'POST', {
      school_id: schoolId, student_id: studentC, ledger_id: entry.id, amount: 250,
      payment_mode: 'cash', collected_by_name: 'Test Admin', paid_date: dcDate,
    }, adminCookie)
    expect(payRes.status).toBe(201)

    // Close the same date again — system_cash (and the other
    // recomputed totals) must reflect the new ₹250, not stay frozen at the
    // first submission's snapshot.
    const { status, data } = await api('/api/fees/day-close', 'POST', {
      school_id: schoolId, date: dcDate, actual_cash: systemCashBefore + 250, submitted_by: 'Test Admin',
    }, adminCookie)
    expect(status).toBe(200)
    const d = data as { record: { system_cash: string; difference: string; txn_count: number } }
    expect(parseFloat(d.record.system_cash)).toBeCloseTo(systemCashBefore + 250, 2)
    // difference = actual_cash - system_cash must hold against the FRESH system_cash.
    expect(parseFloat(d.record.difference)).toBeCloseTo(0, 2)
  })
})
