// Each school's own Cashfree account, for parents' fee payments (#652).
//
// The school's admin enters the App ID and Secret key from the school's Cashfree dashboard. The secret is checked
// with Cashfree, stored encrypted (lib/encryption.ts, ENCRYPTION_KEY) and never sent back to any browser or log.
// Test mode (Cashfree's sandbox) is the default. Live mode, where real money moves, can only be chosen once WLYL
// sets CASHFREE_SCHOOL_LIVE=true on the server.
import { randomBytes } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import pool from './db'
import { CashfreeError, cashfreeBaseUrl, getOrder, type CashfreeConfig, type CashfreeEnv } from './cashfree'
import { decryptSecret, encryptSecret, encryptionReady } from './encryption'
import { ensureFeePayLinkSchema } from './feePayLinksSchema'

// The tables and columns exist after the next schema run; this covers a database one build behind, once per server.
let schemaReady: Promise<void> | null = null
export const feePayTablesReady = () => (schemaReady ??= ensureFeePayLinkSchema(pool).catch(err => { schemaReady = null; throw err }))

export const schoolLiveAllowed = () => process.env.CASHFREE_SCHOOL_LIVE?.trim() === 'true'

export class SchoolCashfreeError extends Error {
  constructor(message: string, readonly status = 400) { super(message) }
}

type Db = Pool | PoolClient
type Row = {
  cashfree_app_id: string | null
  cashfree_secret_encrypted: string | null
  cashfree_env: string
  is_active: boolean
  keys_checked_at: string | null
  updated_at: string | null
  updated_by: string | null
}

async function configRow(schoolId: number, db: Db): Promise<Row | null> {
  // Not with a caller's held client: on Vercel's one-connection pool that would wait for a second connection.
  if (db === pool) await feePayTablesReady()
  const { rows: [row] } = await db.query<Row>(
    `SELECT cashfree_app_id, cashfree_secret_encrypted, cashfree_env, is_active,
            keys_checked_at::text AS keys_checked_at, updated_at::text AS updated_at, updated_by
     FROM school_payment_config WHERE school_id = $1`, [schoolId])
  return row ?? null
}

const envOf = (v: string | null | undefined): CashfreeEnv => v === 'production' ? 'production' : 'sandbox'

function toConfig(row: Row | null): CashfreeConfig | null {
  if (!row?.cashfree_app_id || !row.cashfree_secret_encrypted) return null
  try {
    const env = envOf(row.cashfree_env)
    return { appId: row.cashfree_app_id, secret: decryptSecret(row.cashfree_secret_encrypted), env, baseUrl: cashfreeBaseUrl(env) }
  } catch (err) {
    // Wrong or missing ENCRYPTION_KEY. Never log the stored value.
    console.error('[schoolCashfree] could not read the stored secret:', err instanceof Error ? err.message : 'unknown error')
    return null
  }
}

// The school's keys whatever their state: for reading links made earlier and checking their webhooks.
// A payment made while online payment was on must still be recorded after the school switches it off.
export async function schoolCashfreeKeys(schoolId: number, db: Db = pool): Promise<CashfreeConfig | null> {
  return toConfig(await configRow(schoolId, db))
}

// The keys for taking a new payment: only when the school has switched it on, and live mode only when WLYL allows it.
export async function schoolCashfreeForPayments(schoolId: number, db: Db = pool): Promise<CashfreeConfig | null> {
  const row = await configRow(schoolId, db)
  if (!row?.is_active) return null
  if (envOf(row.cashfree_env) === 'production' && !schoolLiveAllowed()) return null
  return toConfig(row)
}

export type SchoolCashfreeStatus = {
  configured: boolean
  appIdEnd: string | null
  env: CashfreeEnv
  active: boolean
  ready: boolean
  keysCheckedAt: string | null
  updatedAt: string | null
  updatedBy: string | null
  liveAllowed: boolean
  encryptionReady: boolean
}

// What the settings screen shows. Never the secret, and only the end of the App ID.
export async function schoolCashfreeStatus(schoolId: number, db: Db = pool): Promise<SchoolCashfreeStatus> {
  const row = await configRow(schoolId, db)
  const env = envOf(row?.cashfree_env)
  const configured = !!(row?.cashfree_app_id && row.cashfree_secret_encrypted)
  const active = !!row?.is_active
  return {
    configured,
    appIdEnd: row?.cashfree_app_id ? row.cashfree_app_id.slice(-4) : null,
    env,
    active,
    ready: configured && active && encryptionReady() && (env === 'sandbox' || schoolLiveAllowed()),
    keysCheckedAt: row?.keys_checked_at ?? null,
    updatedAt: row?.updated_at ?? null,
    updatedBy: row?.updated_by ?? null,
    liveAllowed: schoolLiveAllowed(),
    encryptionReady: encryptionReady(),
  }
}

// Asks Cashfree for an order that can't exist: 404 means the keys work, 401 or 403 means they don't.
export async function checkCashfreeKeys(cfg: CashfreeConfig): Promise<boolean> {
  try {
    await getOrder(cfg, `wlyl-key-check-${randomBytes(6).toString('hex')}`)
    return true // an order with that id can't exist, but the keys clearly work
  } catch (err) {
    if (err instanceof CashfreeError) {
      if (err.status === 404) return true
      if (err.status === 401 || err.status === 403) return false
    }
    throw err
  }
}

const APP_ID = /^[A-Za-z0-9_.-]{6,100}$/
const SECRET = /^[\x21-\x7e]{10,200}$/

export type SchoolCashfreeInput = { appId?: string; secret?: string; env?: string; active?: boolean }

// Saves the school's keys and settings. New keys are tried with Cashfree first and only saved if they work.
export async function saveSchoolCashfree(schoolId: number, input: SchoolCashfreeInput, actor: string): Promise<SchoolCashfreeStatus> {
  if (!encryptionReady()) throw new SchoolCashfreeError('WLYL needs to set ENCRYPTION_KEY on the server before Cashfree keys can be saved.', 409)
  const current = await configRow(schoolId, pool)
  const appId = (input.appId ?? current?.cashfree_app_id ?? '').trim()
  const secret = input.secret?.trim() || null
  const env = envOf(input.env ?? current?.cashfree_env)
  const active = input.active ?? current?.is_active ?? false

  if (!APP_ID.test(appId)) throw new SchoolCashfreeError('Enter the App ID from your Cashfree dashboard.')
  if (secret && !SECRET.test(secret)) throw new SchoolCashfreeError('That secret key does not look right. Copy it again from your Cashfree dashboard.')
  if (env === 'production' && !schoolLiveAllowed() && (active || input.env === 'production')) {
    throw new SchoolCashfreeError('Live payments are not switched on for schools yet. Use test mode for now.', 409)
  }
  const keysChanged = !!secret || appId !== current?.cashfree_app_id || env !== envOf(current?.cashfree_env)
  if (keysChanged && !secret) throw new SchoolCashfreeError('Enter the secret key too: it goes with the App ID and mode.')
  if (active && !secret && !current?.cashfree_secret_encrypted) throw new SchoolCashfreeError('Add the keys before switching online payment on.')

  if (keysChanged) {
    // A link made with the old keys can only be read with them: let open payments finish first.
    const { rows: [open] } = await pool.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM payment_transactions
       WHERE school_id = $1 AND status IN ('PENDING', 'ACTIVE', 'PARTIALLY_PAID') AND payment_link_expiry > NOW()`, [schoolId])
    if (open?.n) throw new SchoolCashfreeError('A parent has a payment open right now. Try again in two hours, once it has finished.', 409)
    const ok = await checkCashfreeKeys({ appId, secret: secret!, env, baseUrl: cashfreeBaseUrl(env) }).catch(err => {
      console.error('[schoolCashfree] key check failed', err instanceof Error ? err.message : err)
      throw new SchoolCashfreeError('Cashfree could not be reached to check the keys. Try again in a minute.', 502)
    })
    if (!ok) {
      throw new SchoolCashfreeError(env === 'production'
        ? 'Cashfree did not accept these keys for live mode. Check they are the live (production) keys.'
        : 'Cashfree did not accept these keys for test mode. Check they are the test (sandbox) keys.', 422)
    }
  }

  const sealed = secret ? encryptSecret(secret) : null
  await pool.query(
    `INSERT INTO school_payment_config (school_id, cashfree_app_id, cashfree_secret_encrypted, cashfree_env, is_active, keys_checked_at, updated_by, updated_at)
     VALUES ($1, $2, $3, $4, $5, CASE WHEN $3::text IS NOT NULL THEN NOW() END, $6, NOW())
     ON CONFLICT (school_id) DO UPDATE SET
       cashfree_app_id = EXCLUDED.cashfree_app_id,
       cashfree_secret_encrypted = COALESCE(EXCLUDED.cashfree_secret_encrypted, school_payment_config.cashfree_secret_encrypted),
       cashfree_env = EXCLUDED.cashfree_env,
       is_active = EXCLUDED.is_active,
       keys_checked_at = COALESCE(EXCLUDED.keys_checked_at, school_payment_config.keys_checked_at),
       updated_by = EXCLUDED.updated_by,
       updated_at = NOW()`,
    [schoolId, appId, sealed, env, active, actor.slice(0, 200)])
  return schoolCashfreeStatus(schoolId)
}

// Tries the saved keys again, for the settings screen's "Check keys" button.
export async function recheckSchoolCashfree(schoolId: number): Promise<boolean> {
  const cfg = await schoolCashfreeKeys(schoolId)
  if (!cfg) throw new SchoolCashfreeError('There are no saved keys to check.', 404)
  const ok = await checkCashfreeKeys(cfg).catch(() => { throw new SchoolCashfreeError('Cashfree could not be reached. Try again in a minute.', 502) })
  if (ok) await pool.query(`UPDATE school_payment_config SET keys_checked_at = NOW() WHERE school_id = $1`, [schoolId])
  return ok
}
