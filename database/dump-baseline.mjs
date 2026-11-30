import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';

// Read-only introspection used to generate 000_baseline_schema.sql.
const root = path.resolve(import.meta.dirname, '..');
const envPath = path.join(root, '.env.local');
let url = process.env.DATABASE_URL || '';
if (!url && fs.existsSync(envPath)) {
  const line = fs.readFileSync(envPath, 'utf8').split('\n').find((l) => l.startsWith('DATABASE_URL='));
  url = line ? line.slice('DATABASE_URL='.length).trim().replace(/^["']|["']$/g, '') : '';
}
if (!url) throw new Error('DATABASE_URL tidak ditemukan.');
const sql = neon(url);

const TABLES = ['employees', 'attendance_records', 'employee_requests', 'payroll_adjustments'];

const cols = await sql.query(
  `SELECT table_name, column_name, data_type, udt_name, is_nullable, column_default
   FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = ANY($1)
   ORDER BY table_name, ordinal_position`,
  [TABLES],
);
const pk = await sql.query(
  `SELECT conrelid::regclass::text AS tbl, conname, pg_get_constraintdef(oid) AS def
   FROM pg_constraint WHERE contype = 'p' AND conrelid::regclass::text = ANY($1)`,
  [TABLES],
);
const uniq = await sql.query(
  `SELECT conrelid::regclass::text AS tbl, conname, pg_get_constraintdef(oid) AS def
   FROM pg_constraint WHERE contype = 'u' AND conrelid::regclass::text = ANY($1)`,
  [TABLES],
);
const fks = await sql.query(
  `SELECT conrelid::regclass::text AS tbl, conname, pg_get_constraintdef(oid) AS def
   FROM pg_constraint WHERE contype = 'f' AND conrelid::regclass::text = ANY($1)`,
  [TABLES],
);
const checks = await sql.query(
  `SELECT conrelid::regclass::text AS tbl, conname, pg_get_constraintdef(oid) AS def
   FROM pg_constraint WHERE contype = 'c' AND conrelid::regclass::text = ANY($1)`,
  [TABLES],
);
const idx = await sql.query(
  `SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = ANY($1)
   ORDER BY tablename, indexname`,
  [TABLES],
);

const TYPE_MAP = {
  int8: 'bigint', serial8: 'bigserial', int4: 'integer', serial4: 'serial',
  text: 'text', timestamptz: 'timestamp with time zone', timestamp: 'timestamp without time zone',
  date: 'date', jsonb: 'jsonb', bool: 'boolean', numeric: 'numeric',
};

const byTable = new Map();
for (const c of cols) {
  if (!byTable.has(c.table_name)) byTable.set(c.table_name, []);
  byTable.get(c.table_name).push(c);
}

const lines = [];
lines.push('-- Generated from the live Neon schema by database/dump-baseline.mjs.');
lines.push('-- Creates the business tables the application reads and writes. Migrations 001-003');
lines.push('-- are additive on top of this and use IF NOT EXISTS, so applying them again is safe.');
lines.push('--');
lines.push('-- Before this file existed, database/migrations/ only defined local_auth_users and');
lines.push('-- local_auth_sessions: employees, attendance_records, employee_requests and');
lines.push('-- payroll_adjustments were ALTER-ed by 002/003 but never created anywhere in the');
lines.push('-- repository, so no checkout could reproduce production.');
lines.push('');
lines.push('BEGIN;');
lines.push('');

const constraintLines = (tbl, list) =>
  list.filter((r) => r.tbl === tbl).map((r) => `  CONSTRAINT ${r.conname} ${r.def}`);

for (const tbl of TABLES) {
  const list = byTable.get(tbl) || [];
  if (!list.length) { lines.push(`-- WARNING: ${tbl} not found in live schema, skipped.`, ''); continue; }
  const defs = list.map((c) => {
    const type = TYPE_MAP[c.udt_name] || c.data_type;
    let piece = `  ${c.column_name} ${type}`;
    if (String(c.column_default ?? '').startsWith('nextval(')) piece = `  ${c.column_name} serial8`;
    if (c.is_nullable === 'NO' && !String(c.column_default ?? '').startsWith('nextval(')) piece += ' NOT NULL';
    if (c.column_default != null && !String(c.column_default).startsWith('nextval(')) piece += ` DEFAULT ${c.column_default}`;
    return piece;
  });
  const all = [...defs, ...constraintLines(tbl, pk), ...constraintLines(tbl, uniq), ...constraintLines(tbl, fks), ...constraintLines(tbl, checks)];
  lines.push(`CREATE TABLE IF NOT EXISTS ${tbl} (`);
  lines.push(all.join(',\n'));
  lines.push(');', '');
}

// Indexes that are not implied by a constraint.
const constraintIndexes = new Set([...pk, ...uniq].map((r) => r.conname));
for (const i of idx) {
  if (constraintIndexes.has(i.indexname)) continue;
  lines.push(`${i.indexdef.replace('CREATE UNIQUE INDEX', 'CREATE UNIQUE INDEX IF NOT EXISTS').replace('CREATE INDEX', 'CREATE INDEX IF NOT EXISTS')};`);
}
lines.push('', 'COMMIT;');

const out = path.join(root, 'database', 'migrations', '000_baseline_schema.sql');
fs.writeFileSync(out, lines.join('\n') + '\n');
console.log('Wrote', out);
console.log('tables:', TABLES.join(', '));
console.log('constraints: pk', pk.length, 'unique', uniq.length, 'fk', fks.length, 'check', checks.length, 'indexes', idx.length);
