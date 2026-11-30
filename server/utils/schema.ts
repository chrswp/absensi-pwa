import { createError } from "nitro/h3";
import { sql } from "./db";

/**
 * Columns the application requires, per table. Kept here so a schema/code
 * mismatch surfaces as one actionable error instead of an opaque Postgres 42703
 * that the UI then misreports as "you have no data".
 *
 * Mirrors database/migrations/: 002 adds break_minutes + early_leave_*,
 * 003 adds the absolute clock timestamps and overtime confirmation fields.
 */
const REQUIRED: Record<string, string[]> = {
  employees: [
    "id", "username", "name", "phone", "email", "emergency_phone", "bank_name",
    "bank_account", "job_title", "monthly_salary", "holiday_incentive",
    "work_start", "work_end", "break_minutes", "work_days", "status",
  ],
  attendance_records: [
    "id", "employee_id", "work_date", "clock_in", "clock_out", "photo",
    "location", "coords", "early_leave_reason", "early_leave_approved_by",
    "early_leave_approved_at", "clock_in_at", "clock_out_at", "overtime_status",
    "overtime_confirmed_date",
  ],
  employee_requests: ["id", "employee_id", "kind", "request_date", "note", "status", "created_at"],
  payroll_adjustments: ["id", "employee_id", "payroll_month", "options"],
  local_auth_users: ["id", "username", "name", "password_hash", "role", "created_at"],
  local_auth_sessions: ["token_hash", "user_id", "expires_at", "created_at"],
};

const CACHE_TTL_MS = 60_000;
let cache: { checkedAt: number; missing: string[] } | null = null;

/** Tables/columns the code expects but the database does not yet provide. */
export async function missingSchemaColumns(force = false): Promise<string[]> {
  if (!force && cache && Date.now() - cache.checkedAt < CACHE_TTL_MS) return cache.missing;

  const rows = (await sql`SELECT table_name, column_name FROM information_schema.columns`) as {
    table_name: string;
    column_name: string;
  }[];
  const present = new Set(rows.map((row) => `${row.table_name}.${row.column_name}`));

  const missing: string[] = [];
  for (const [table, columns] of Object.entries(REQUIRED)) {
    const tableExists = rows.some((row) => row.table_name === table);
    if (!tableExists) {
      missing.push(`${table} (tabel tidak ada)`);
      continue;
    }
    for (const column of columns) {
      if (!present.has(`${table}.${column}`)) missing.push(`${table}.${column}`);
    }
  }

  cache = { checkedAt: Date.now(), missing };
  return missing;
}

/**
 * Throws a 507 (Insufficient Storage — a deliberately unused-by-us code that is
 * easy to spot in logs) listing exactly which migrations are outstanding.
 */
export async function assertSchema(): Promise<void> {
  const missing = await missingSchemaColumns();
  if (missing.length === 0) return;
  throw createError({
    statusCode: 507,
    statusMessage:
      `Skema database belum sesuai kode aplikasi. Kolom/tabel hilang: ${missing.join(", ")}. ` +
      "Jalankan migrasi tertunda: node database/run-migrations.mjs",
  });
}