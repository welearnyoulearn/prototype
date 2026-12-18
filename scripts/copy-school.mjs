#!/usr/bin/env node
/**
 * copy-school.mjs — copy ONE school (and all its data, logins included) from
 * a source DB (dev) into a target DB (prod). INSERT-ONLY: never updates or
 * deletes anything in the target, and never touches other schools.
 *
 * Usage (dry run is the default and writes nothing):
 *   DEV_DATABASE_URL=... PROD_DATABASE_URL=... node scripts/copy-school.mjs --school-id 147
 *   DEV_DATABASE_URL=... PROD_DATABASE_URL=... node scripts/copy-school.mjs --school-id 147 --apply
 *
 * Options:
 *   --school-id <n>        school to copy (required)
 *   --apply                actually write to the target (single transaction)
 *   --skip <t1,t2,...>     tables to skip (e.g. big log tables)
 *
 * Behaviour:
 *  - Copies every public table that has a school_id column (plus the schools row)
 *    in foreign-key order, keeping the original primary keys.
 *  - Only columns present in BOTH databases are copied (prod may lag dev's
 *    schema); dropped columns are reported.
 *  - Aborts and rolls back on ANY conflict (duplicate id/email/code, missing FK
 *    parent, ...). Nothing is half-copied.
 *  - After inserting, bumps each serial sequence in the target past the max id.
 *  - Verifies per-table row counts match before COMMIT.
 */
import pg from 'pg'

const args = process.argv.slice(2)
const flag = (n) => args.includes(n)
const val = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined }

const schoolId = Number(val('--school-id'))
const apply = flag('--apply')
const skip = new Set((val('--skip') ?? '').split(',').filter(Boolean))
const SRC = process.env.DEV_DATABASE_URL
const DST = process.env.PROD_DATABASE_URL

if (!Number.isInteger(schoolId) || !SRC || !DST) {
  console.error('Need --school-id <n>, DEV_DATABASE_URL and PROD_DATABASE_URL.')
  process.exit(1)
}
if (SRC === DST) { console.error('Source and target are the same database. Aborting.'); process.exit(1) }

const ssl = { rejectUnauthorized: false }
const src = new pg.Client({ connectionString: SRC, ssl })
const dst = new pg.Client({ connectionString: DST, ssl })
const q = (c, sql, p) => c.query(sql, p).then((r) => r.rows)
const ident = (s) => '"' + s.replace(/"/g, '""') + '"'

const colsOf = async (c) => {
  const rows = await q(c, `select table_name, column_name from information_schema.columns
    where table_schema='public' order by table_name, ordinal_position`)
  const m = new Map()
  for (const r of rows) (m.get(r.table_name) ?? m.set(r.table_name, []).get(r.table_name)).push(r.column_name)
  return m
}

await src.connect(); await dst.connect()
try {
  const srcCols = await colsOf(src)
  const dstCols = await colsOf(dst)

  const srcSchool = (await q(src, 'select * from schools where id=$1', [schoolId]))[0]
  if (!srcSchool) throw new Error(`School ${schoolId} not found in source.`)
  console.log(`Source school: #${srcSchool.id} "${srcSchool.name}" (${srcSchool.school_code})`)

  const clash = await q(dst, 'select id, name from schools where id=$1 or school_code=$2', [schoolId, srcSchool.school_code])
  if (clash.length) throw new Error(`Target already has a clashing school: ${JSON.stringify(clash)}. Aborting.`)

  const baseTables = new Set((await q(src, `select table_name from information_schema.tables
    where table_schema='public' and table_type='BASE TABLE'`)).map((r) => r.table_name))
  const scoped = [...srcCols.entries()]
    .filter(([t, c]) => baseTables.has(t) && c.includes('school_id') && !skip.has(t))
    .map(([t]) => t)

  const missingInDst = scoped.filter((t) => !dstCols.has(t))
  if (missingInDst.length) {
    const withRows = []
    for (const t of missingInDst) {
      const n = Number((await q(src, `select count(*) n from ${ident(t)} where school_id=$1`, [schoolId]))[0].n)
      if (n) withRows.push(`${t}(${n})`)
    }
    if (withRows.length) throw new Error(`Tables with data missing in target (run migrations on prod first): ${withRows.join(', ')}`)
  }
  const tables = scoped.filter((t) => dstCols.has(t))

  // FK order among the selected tables (parents first)
  const fks = await q(src, `select c.conrelid::regclass::text child, c.confrelid::regclass::text parent
    from pg_constraint c where c.contype='f' and c.connamespace='public'::regnamespace`)
  const deps = new Map(tables.map((t) => [t, new Set()]))
  for (const { child, parent } of fks) {
    const ch = child.replace(/"/g, ''), pa = parent.replace(/"/g, '')
    if (ch !== pa && deps.has(ch) && deps.has(pa)) deps.get(ch).add(pa)
  }
  const ordered = []
  const done = new Set()
  while (ordered.length < tables.length) {
    const ready = tables.filter((t) => !done.has(t) && [...deps.get(t)].every((d) => done.has(d)))
    const next = ready.length ? ready : tables.filter((t) => !done.has(t)).slice(0, 1) // cycle: let the DB complain
    for (const t of next) { ordered.push(t); done.add(t) }
  }

  // Dry-run report
  const plan = []
  for (const t of ordered) {
    const common = srcCols.get(t).filter((c) => dstCols.get(t).includes(c))
    const dropped = srcCols.get(t).filter((c) => !dstCols.get(t).includes(c))
    const n = Number((await q(src, `select count(*) n from ${ident(t)} where school_id=$1`, [schoolId]))[0].n)
    if (n) plan.push({ t, n, common, dropped })
  }
  console.log('\nPlan (tables with rows):')
  for (const p of plan) {
    console.log(`  ${p.t.padEnd(34)} ${String(p.n).padStart(6)} rows${p.dropped.length ? `   [columns not in target, dropped: ${p.dropped.join(', ')}]` : ''}`)
  }
  console.log(`  ${'schools'.padEnd(34)}      1 rows`)
  console.log(`\nTotal: ${plan.reduce((a, p) => a + p.n, 0) + 1} rows in ${plan.length + 1} tables`)

  // Non-school-scoped tables that reference school-scoped rows would be missed
  const orphanChildren = [...new Set(fks.map((f) => f.child.replace(/"/g, '')))]
    .filter((t) => baseTables.has(t) && !srcCols.get(t).includes('school_id') && !skip.has(t))
    .filter((t) => fks.some((f) => f.child.replace(/"/g, '') === t && deps.has(f.parent.replace(/"/g, ''))))
  if (orphanChildren.length) {
    console.log(`\nWARNING: tables without school_id that reference school data (NOT copied): ${orphanChildren.join(', ')}`)
  }

  if (!apply) { console.log('\nDry run only. Re-run with --apply to write to the target.'); process.exit(0) }

  await dst.query('BEGIN')
  const cols = (arr) => arr.map(ident).join(', ')
  const copyRows = async (t, common, where, params) => {
    const rows = await q(src, `select ${cols(common)} from ${ident(t)} where ${where}`, params)
    const BATCH = 500
    for (let i = 0; i < rows.length; i += BATCH) {
      await dst.query(
        `insert into ${ident(t)} (${cols(common)})
         select ${cols(common)} from json_populate_recordset(null::${ident(t)}, $1::json)`,
        [JSON.stringify(rows.slice(i, i + BATCH))],
      )
    }
    return rows.length
  }

  const schoolCommon = srcCols.get('schools').filter((c) => dstCols.get('schools').includes(c))
  await copyRows('schools', schoolCommon, 'id=$1', [schoolId])
  for (const p of plan) {
    process.stdout.write(`copying ${p.t} ... `)
    console.log(await copyRows(p.t, p.common, 'school_id=$1', [schoolId]))
  }

  // Bump sequences so future inserts in the target don't collide
  for (const t of ['schools', ...plan.map((p) => p.t)]) {
    for (const { column_name } of await q(dst, `select column_name from information_schema.columns
      where table_schema='public' and table_name=$1`, [t])) {
      const seq = (await q(dst, `select pg_get_serial_sequence($1, $2) s`, [`public.${ident(t)}`, column_name]))[0].s
      if (seq) await dst.query(`select setval($1, greatest((select coalesce(max(${ident(column_name)}),1) from ${ident(t)}), (select last_value from ${seq})))`, [seq])
    }
  }

  // Verify counts, then commit
  for (const p of plan) {
    const n = Number((await q(dst, `select count(*) n from ${ident(p.t)} where school_id=$1`, [schoolId]))[0].n)
    if (n !== p.n) throw new Error(`Count mismatch in ${p.t}: source ${p.n}, target ${n}`)
  }
  await dst.query('COMMIT')
  console.log('\nDONE: committed. All row counts verified.')
} catch (e) {
  try { await dst.query('ROLLBACK') } catch {}
  console.error('\nFAILED, rolled back (target unchanged):', e.message)
  process.exitCode = 1
} finally {
  await src.end(); await dst.end()
}
