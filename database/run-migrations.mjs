#!/usr/bin/env node
/**
 * Applies database/migrations/*.sql in filename order, recording each in
 * schema_migrations so re-runs are no-ops.
 *
 *   node database/run-migrations.mjs --status    read-only: what is applied/pending
 *   node database/run-migrations.mjs --dry-run   read-only: show the statements
 *   node database/run-migrations.mjs --adopt <files...>
 *                                                record already-satisfied
 *                                                migrations without running them
 *   node database/run-migrations.mjs             apply pending migrations
 *
 * --status and --dry-run perform no writes at all, including not creating the
 * bookkeeping table.
 *
 * Every migration in this repository is written to be idempotent, and 000 uses
 * CREATE TABLE IF NOT EXISTS, so running this against an existing database only
 * fills gaps. Each migration executes inside one transaction, so a half-applied
 * migration rolls back rather than leaving the schema inconsistent.
 *
 * A database that already satisfies some migrations (because they were applied by
 * hand before this runner existed) should use --adopt rather than re-executing
 * them: it keeps the recorded history honest about what actually ran.
 */
import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';

/**
 * Creates the bookkeeping table only when we are actually going to write.
 * --status and --dry-run must stay read-only: an earlier revision of this script
 * ran CREATE TABLE IF NOT EXISTS unconditionally, so a "read-only" check wrote a
 * table to the live database.
 */
async function migrationsTableExists() {
  const rows = await sql.query(
    `SELECT to_regclass('public.schema_migrations') AS reg`,
  );
  return rows[0]?.reg != null;
}

async function ensureMigrationsTable() {
  if (await migrationsTableExists()) return;
  await sql`CREATE TABLE schema_migrations (
    version text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now())`;
  console.log('Created schema_migrations bookkeeping table.');
}

/** Records versions without executing them, for a database predating this runner. */
async function adopt(files) {
  if (!files.length) { console.log('Nothing to adopt.'); return; }
  await ensureMigrationsTable();
  for (const file of files) {
    await sql.query(
      `INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING`,
      [file],
    );
    console.log('Recorded as already applied (not executed): ' + file);
  }
}

const root = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const dryRun = has('--dry-run');
const statusOnly = has('--status');
const adoptFlag = has('--adopt');
// Anything that writes must be asked for explicitly and cannot combine with a
// read-only flag.
const readOnly = dryRun || statusOnly;
if (adoptFlag && readOnly) {
  console.error('--adopt writes bookkeeping; it cannot be combined with --status or --dry-run.');
  process.exit(1);
}

function connectionString() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL.trim().replace(/^["']|["']$/g, '');
  const envPath = path.join(root, '.env.local');
  if (!fs.existsSync(envPath)) return '';
  const line = fs.readFileSync(envPath, 'utf8').split('\n').find((l) => l.startsWith('DATABASE_URL='));
  return line ? line.slice('DATABASE_URL='.length).trim().replace(/^["']|["']$/g, '') : '';
}

const url = connectionString();
if (!url) {
  console.error('DATABASE_URL tidak disetel (cek environment atau .env.local).');
  process.exit(1);
}
const sql = neon(url);

/**
 * Splits a .sql file into statements. A naive split on ";" would break on the
 * ::text / ::jsonb casts and on semicolons inside string literals or comments,
 * so quoting and comment state are tracked and only top-level semicolons count.
 */
function splitStatements(text) {
  const out = [];
  let current = '';
  let quote = null;
  let dollarTag = null;
  let lineComment = false;
  let blockComment = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (lineComment) {
      current += ch;
      if (ch === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      current += ch;
      if (ch === '*' && next === '/') { current += next; i++; blockComment = false; }
      continue;
    }
    if (quote) {
      current += ch;
      if (ch === quote) {
        if (next === quote) { current += next; i++; } else quote = null;
      }
      continue;
    }
    if (dollarTag) {
      current += ch;
      if (text.startsWith(dollarTag, i)) { const end = i + dollarTag.length; current += dollarTag; i = end - 1; dollarTag = null; }
      continue;
    }
    if (ch === '-' && next === '-') { lineComment = true; current += ch; continue; }
    if (ch === '/' && next === '*') { blockComment = true; current += ch; continue; }
    if (ch === "'") { quote = "'"; current += ch; continue; }
    if (ch === '"') { quote = '"'; current += ch; continue; }
    if (ch === '$' && /^\$[A-Za-z0-9_]*\$/.test(text.slice(i))) {
      dollarTag = /^\$[A-Za-z0-9_]*\$/.exec(text.slice(i))[0];
      current += dollarTag;
      i += dollarTag.length - 1;
      continue;
    }
    if (ch === ';') {
      const statement = current.trim();
      if (statement) out.push(statement);
      current = '';
      continue;
    }
    current += ch;
  }
  const trailing = current.trim();
  if (trailing) out.push(trailing);
  // BEGIN/COMMIT are redundant here because each migration is wrapped in a
  // transaction by this runner.
  return out.filter((s) => !/^(BEGIN|COMMIT|START\s+TRANSACTION)$/i.test(s));
}

const migrationsDir = path.join(root, 'database', 'migrations');
const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
if (!files.length) { console.error('Tidak ada migrasi di ' + migrationsDir); process.exit(1); }

// Read-only modes must not create the bookkeeping table, and must tolerate it
// being absent: a database predating this runner simply has no recorded versions.
const hasTable = await migrationsTableExists();
const applied = hasTable
  ? new Set((await sql`SELECT version FROM schema_migrations ORDER BY version`).map((r) => r.version))
  : new Set();
if (!hasTable && !readOnly && !adoptFlag) await ensureMigrationsTable();

console.log('Migrations found : ' + files.length);
console.log('Bookkeeping table: ' + (hasTable ? 'schema_migrations present' : 'schema_migrations absent'));
console.log('Already applied  : ' + (applied.size ? [...applied].sort().join(', ') : '(none)'));

const pending = files.filter((f) => !applied.has(f));
if (!pending.length) console.log('\nNothing to apply. Schema is up to date.');
else {
  console.log('\nPending:');
  for (const file of pending) {
    const statements = splitStatements(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
    console.log(`  ${file}  (${statements.length} statement${statements.length === 1 ? '' : 's'})`);
    if (dryRun) for (const s of statements) console.log('      ' + s.replace(/\s+/g, ' ').slice(0, 110));
  }
}

if (readOnly) { console.log('\nRead-only mode: no changes written.'); process.exit(0); }

if (adoptFlag) {
  // --adopt takes an explicit list so nothing is silently marked done.
  // Usage: node database/run-migrations.mjs --adopt 000_... 001_...
  const requested = args.filter((a) => !a.startsWith('--'));
  if (!requested.length) {
    console.error('\n--adopt needs migration filenames, e.g.\n  node database/run-migrations.mjs --adopt 000_baseline_schema.sql 001_username_password_auth.sql 002_attendance_fulfillment.sql');
    process.exit(1);
  }
  const unknown = requested.filter((name) => !files.includes(name));
  if (unknown.length) { console.error('Migrations not found: ' + unknown.join(', ')); process.exit(1); }
  await adopt(requested);
  console.log('\nBookkeeping updated. No SQL from those files was executed.');
  process.exit(0);
}

if (!pending.length) process.exit(0);

for (const file of pending) {
  const statements = splitStatements(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
  // The HTTP driver's transaction() requires every element to be a query promise
  // produced by sql`...` or sql.query(...) — it validates with
  // `element instanceof NeonQueryPromise` and throws otherwise. Plain
  // { statement, params } objects are the *websocket* driver's shape, so they are
  // rejected here. sql.query() does not execute until awaited, so collecting the
  // promises and handing them to transaction() keeps the whole migration atomic.
  const queries = [
    ...statements.map((s) => sql.query(s)),
    sql.query(`INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING`, [file]),
  ];
  try {
    await sql.transaction(queries);
    console.log('Applied ' + file);
  } catch (error) {
    console.error(`\nFAILED ${file}: ${error.message}`);
    console.error('This migration was rolled back. Earlier migrations remain applied.');
    process.exit(1);
  }
}
console.log('\nDone. Restart the Nitro server so it re-checks the schema.');
