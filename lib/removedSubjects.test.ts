// A subject removed from a class stays removed when the database is upgraded. Needs an empty LOCAL database of its own:
//   UPGRADE_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:5432/wlyl_upgrade npx tsx --test lib/removedSubjects.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'

const url = process.env.UPGRADE_TEST_DATABASE_URL
if (url && !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('UPGRADE_TEST_DATABASE_URL must be a local database')

test('a database upgrade does not give a class back a subject that was removed from it', { skip: url ? false : 'set UPGRADE_TEST_DATABASE_URL to an empty local database' }, async () => {
  process.env.DATABASE_URL = url
  const { default: pool, initDB } = await import('./db')
  try {
    await initDB()
    const one = async (sql: string, values: unknown[] = []) => (await pool.query(sql, values)).rows[0]
    const code = `up${Date.now()}`
    const school = (await one(`INSERT INTO schools (name, school_code) VALUES ($1, $1) RETURNING id`, [code])).id
    const cls = (await one(`INSERT INTO classes (school_id, grade, section) VALUES ($1, '6', 'A') RETURNING id`, [school])).id
    await one(`INSERT INTO school_subjects (school_id, subject_name, board, grade, academic_year) VALUES ($1, 'French', 'CBSE', '6', '2026-27')`, [school])
    await one(`INSERT INTO class_subjects (class_id, subject_name, periods_per_week) VALUES ($1, 'Maths', 6)`, [cls])
    const current = (await one('SELECT MAX(schema_version) AS schema_version FROM app_bootstrap_state')).schema_version

    await one(`UPDATE app_bootstrap_state SET schema_version = 12`)   // the next start upgrades the database
    await initDB()

    assert.equal((await one('SELECT MAX(schema_version) AS schema_version FROM app_bootstrap_state')).schema_version, current, 'the upgrade ran')
    const { rows } = await pool.query('SELECT subject_name, periods_per_week FROM class_subjects WHERE class_id = $1', [cls])
    assert.deepEqual(rows, [{ subject_name: 'Maths', periods_per_week: 6 }])
  } finally { await pool.end() }
})
