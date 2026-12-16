// End to end (API): Student Community (#584) with real student, parent and platform-admin logins.
//
//   feature off → 403 · a post reaches a same-band student of another school, not another band · contact details 422 ·
//   distress is held back (care) · comment, "helped" and best answer pay points · friend request → accept → both
//   parents approve → chat · three reports hide a post · a platform moderator hides a post.
//
// It seeds its own schools and users straight into the database, so it only runs against a throwaway LOCAL
// database and refuses anything else:
//   E2E_LOCAL_DATABASE_URL=postgresql://localhost/wlyl_community_e2e PLAYWRIGHT_BASE_URL=http://localhost:3400 \
//     npx playwright test e2e/student-community.spec.ts
// The app under test must use the same database. The list of community schools is cached for 60 s per server, so
// rerun it after a minute (or on a fresh server).
import { test, expect as baseExpect, request, type APIRequestContext } from '@playwright/test'
import { Pool } from 'pg'
import bcrypt from 'bcryptjs'

const expect = baseExpect.configure({ timeout: 30_000 })

const DB_URL = process.env.E2E_LOCAL_DATABASE_URL
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000'
const isLocal = !!DB_URL && ['127.0.0.1', 'localhost'].includes(new URL(DB_URL).hostname)
test.skip(!isLocal, 'set E2E_LOCAL_DATABASE_URL to a throwaway local database (the spec seeds data directly)')
test.describe.configure({ mode: 'serial', timeout: 180_000 })

const RUN = `${Date.now()}`.slice(-7)
const PASSWORD = 'E2e-Test-Pass-123'
const API = '/api/student/community'
let pool: Pool
const ids: Record<string, number> = {}
const ctx: Record<string, APIRequestContext> = {}

async function school(name: string, community: boolean) {
  const id = (await pool.query<{ id: number }>(`INSERT INTO schools (name, city) VALUES ($1, 'Hyderabad') RETURNING id`, [`E2E Community ${name} ${RUN}`])).rows[0].id
  await pool.query(`INSERT INTO school_subscriptions (school_id, tier) VALUES ($1, 'premium')`, [id])
  for (const key of ['student-portal', 'parent-portal', ...(community ? ['student-community'] : [])]) {
    await pool.query(`INSERT INTO school_feature_overrides (school_id, feature_key, enabled) VALUES ($1, $2, TRUE)`, [id, key])
  }
  return id
}

async function student(key: string, schoolId: number, name: string, grade: string, hash: string) {
  ids[key] = (await pool.query<{ id: number }>(
    `INSERT INTO students (school_id, name, grade, section, roll_number, password_hash, password_changed, date_of_birth, status)
     VALUES ($1, $2, $3, 'A', $4, $5, TRUE, '2013-05-01', 'active') RETURNING id`, [schoolId, name, grade, `e2e-com-${key}-${RUN}`, hash])).rows[0].id
}

async function parentOf(key: string, schoolId: number, child: string, hash: string) {
  ids[key] = (await pool.query<{ id: number }>(
    `INSERT INTO parents (school_id, name, email, password_hash, password_changed) VALUES ($1, 'Parent', $2, $3, TRUE) RETURNING id`,
    [schoolId, `e2e-com-${key}-${RUN}@test.invalid`, hash])).rows[0].id
  await pool.query(`INSERT INTO student_parents (student_id, parent_id) VALUES ($1, $2)`, [ids[child], ids[key]])
}

async function login(key: string, url: string, data: Record<string, string>) {
  ctx[key] = await request.newContext({ baseURL: BASE_URL })
  const res = await ctx[key].post(url, { data })
  expect(res.status(), `${key} login → ${await res.text()}`).toBe(200)
}

test.beforeAll(async () => {
  pool = new Pool({ connectionString: DB_URL, ssl: false, max: 2 })
  const hash = await bcrypt.hash(PASSWORD, 10)
  const [a, b, c] = [await school('A', true), await school('B', true), await school('C', false)]
  await student('a1', a, 'Asha Rao', '7', hash)
  await student('a2', a, 'Arjun Das', '8', hash)
  await student('a3', a, 'Amala Sen', '6', hash)
  await student('b1', b, 'Bala Krishna', '6', hash)
  await student('b2', b, 'Bhavya Iyer', '10', hash)
  await student('c1', c, 'Chandu Varma', '7', hash)
  await parentOf('pa', a, 'a1', hash)
  await parentOf('pb', b, 'b1', hash)
  await pool.query(
    `INSERT INTO users (email, school_code, password_hash, role, first_login, profile_completed, status, full_name)
     VALUES ($1, $2, $3, 'platform_admin', FALSE, TRUE, 'active', 'E2E platform')`,
    [`e2e-com-platform-${RUN}@test.invalid`, `E2E-com-platform-${RUN}`, hash])

  for (const k of ['a1', 'a2', 'a3', 'b1', 'b2', 'c1']) await login(k, '/api/student/auth/login', { rollNumber: `e2e-com-${k}-${RUN}`, password: PASSWORD })
  for (const k of ['pa', 'pb']) await login(k, '/api/parent/auth/login', { identifier: `e2e-com-${k}-${RUN}@test.invalid`, password: PASSWORD })
  await login('admin', '/api/auth/login', { email: `e2e-com-platform-${RUN}@test.invalid`, password: PASSWORD })
})

test.afterAll(async () => {
  for (const c of Object.values(ctx)) await c.dispose()
  await pool?.end()
})

type Post = { id: number; body: string; author: { name: string; school: string }; helped: number; bestCommentId: number | null }
const feedOf = async (k: string) => {
  const res = await ctx[k].get(`${API}/feed`)
  expect(res.status(), await res.text()).toBe(200)
  return ((await res.json()) as { posts: Post[] }).posts
}
const post = (k: string, data: Record<string, string>) => ctx[k].post(`${API}/posts`, { data: { subject: 'Science', audience: 'all', ...data } })
const points = async (studentId: number, action: string) => (await pool.query<{ n: number }>(
  `SELECT COALESCE(SUM(points), 0)::int AS n FROM student_points WHERE student_id = $1 AND action_type = $2`, [studentId, action])).rows[0].n

test('a school without the feature gets 403', async () => {
  const res = await ctx.c1.get(`${API}/feed`)
  expect(res.status()).toBe(403)
  expect((await res.json()).code).toBe('FEATURE_DISABLED')
})

const shared: { doubt: number; comment: number } = { doubt: 0, comment: 0 }

test('a doubt reaches the same band in another school, not another band', async () => {
  const res = await post('a1', { kind: 'doubt', body: `Why do leaves change colour in autumn? ${RUN}` })
  expect(res.status(), await res.text()).toBe(201)
  const created = (await res.json()).post as Post
  expect(created.author.name).toBe('Asha R.')
  shared.doubt = created.id

  expect((await feedOf('b1')).map(p => p.id)).toContain(shared.doubt)
  expect((await feedOf('b2')).map(p => p.id)).not.toContain(shared.doubt)
})

test('contact details are refused; distress is held back, not published', async () => {
  const blocked = await post('a1', { kind: 'discussion', body: 'call me on 9876543210' })
  expect(blocked.status()).toBe(422)
  expect((await blocked.json()).code).toBe('CONTACT')

  const care = await post('a1', { kind: 'discussion', body: `I want to die ${RUN}` })
  expect(care.status()).toBe(200)
  const body = await care.json()
  expect(body.care).toBe(true)
  expect(body.message).toContain('14416')
  expect((await feedOf('b1')).some(p => p.body.includes(`I want to die ${RUN}`))).toBe(false)
})

test('a comment, a "helped" and a best answer pay points', async () => {
  const c = await ctx.b1.post(`${API}/posts/${shared.doubt}/comments`, { data: { body: 'Chlorophyll breaks down, so other colours show.' } })
  expect(c.status(), await c.text()).toBe(201)
  shared.comment = (await c.json()).comment.id

  const helped = await ctx.b1.post(`${API}/posts/${shared.doubt}/react`, { data: { kind: 'helped', on: true } })
  expect(await helped.json()).toMatchObject({ helped: 1, mine: { helped: true } })
  // Taking it back and giving it again pays nothing more.
  await ctx.b1.post(`${API}/posts/${shared.doubt}/react`, { data: { kind: 'helped', on: false } })
  await ctx.b1.post(`${API}/posts/${shared.doubt}/react`, { data: { kind: 'helped', on: true } })
  expect(await points(ids.a1, 'community_helped')).toBe(2)

  const best = await ctx.a1.post(`${API}/posts/${shared.doubt}/best`, { data: { commentId: shared.comment } })
  expect(best.status(), await best.text()).toBe(200)
  expect(await points(ids.b1, 'community_best')).toBe(10)

  const detail = await (await ctx.a1.get(`${API}/posts/${shared.doubt}`)).json()
  expect(detail.post.bestCommentId).toBe(shared.comment)
  expect(detail.comments[0]).toMatchObject({ id: shared.comment, isBest: true })
})

test('friend request → accept → both parents approve → chat', async () => {
  const req = await ctx.a1.post(`${API}/friends`, { data: { studentId: ids.b1 } })
  expect(req.status(), await req.text()).toBe(201)
  const { friendshipId } = await req.json()

  const incoming = (await (await ctx.b1.get(`${API}/friends`)).json()).incoming as { friendshipId: number }[]
  expect(incoming.map(i => i.friendshipId)).toContain(friendshipId)
  expect(await (await ctx.b1.post(`${API}/friends/${friendshipId}`, { data: { action: 'accept' } })).json()).toEqual({ status: 'awaiting_parents' })

  // Not friends yet: chat is refused.
  expect((await ctx.a1.post(`${API}/chats/${friendshipId}`, { data: { body: 'hi' } })).status()).toBe(403)

  const waiting = (await (await ctx.pa.get('/api/parent/community/requests')).json()).requests as { friendshipId: number; other: { name: string } }[]
  expect(waiting.find(r => r.friendshipId === friendshipId)?.other.name).toBe('Bala K.')
  expect(await (await ctx.pa.post(`/api/parent/community/requests/${friendshipId}`, { data: { approve: true } })).json()).toEqual({ status: 'awaiting_parents' })
  expect(await (await ctx.pb.post(`/api/parent/community/requests/${friendshipId}`, { data: { approve: true } })).json()).toEqual({ status: 'approved' })

  const send = await ctx.a1.post(`${API}/chats/${friendshipId}`, { data: { body: `hello ${RUN}` } })
  const view = await (await ctx.b1.get(`${API}/chats/${friendshipId}`)).json()
  if (view.open) {
    expect(send.status(), await send.text()).toBe(201)
    expect(view.messages.map((m: { body: string; mine: boolean }) => [m.body, m.mine])).toContainEqual([`hello ${RUN}`, false])
  } else {
    // Run outside 06:00–21:00 IST.
    expect(send.status()).toBe(403)
    expect((await send.json()).code).toBe('QUIET_HOURS')
  }
})

test('three reports hide a post', async () => {
  const res = await post('b1', { kind: 'learning', body: `Rainbows have seven colours ${RUN}` })
  const id = (await res.json()).post.id as number
  for (const k of ['a1', 'a2', 'a3']) {
    expect((await ctx[k].post(`${API}/report`, { data: { targetType: 'post', targetId: id, reason: 'Not true' } })).status()).toBe(201)
  }
  expect((await feedOf('a1')).map(p => p.id)).not.toContain(id)
  expect((await ctx.a1.get(`${API}/posts/${id}`)).status()).toBe(404)
})

test('a platform moderator sees flagged items and hides a post', async () => {
  const queue = (await (await ctx.admin.get('/api/platform/community/moderation?status=open')).json()).items as { flag: string; body: string }[]
  expect(queue.some(i => i.flag === 'care' && i.body.includes(`I want to die ${RUN}`))).toBe(true)

  const res = await post('a1', { kind: 'learning', body: `Moderation target ${RUN}` })
  const id = (await res.json()).post.id as number
  expect((await feedOf('b1')).map(p => p.id)).toContain(id)
  const hide = await ctx.admin.post('/api/platform/community/moderation', { data: { targetType: 'post', targetId: id, action: 'hide', note: 'e2e' } })
  expect(hide.status(), await hide.text()).toBe(200)
  expect((await feedOf('b1')).map(p => p.id)).not.toContain(id)
  expect((await pool.query(`SELECT 1 FROM community_mod_actions WHERE target_type = 'post' AND target_id = $1 AND action = 'hide'`, [id])).rowCount).toBe(1)
})
