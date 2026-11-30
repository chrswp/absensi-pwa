/**
 * Shared SQL column projections for the read models the app serves.
 *
 * Two classes of bug are prevented here, at the only boundary that matters:
 *
 * 1. `int8` (bigint) columns are returned as JavaScript *strings* by the Neon
 *    driver to avoid silent precision loss. Downstream `+` then concatenates
 *    instead of adding, which is how "Total upah bulanan" rendered as
 *    Rp 65.000.006.200.000.349.... Casting to float8 makes them numbers.
 *    Rupiah values of this magnitude are exact in float8 (well inside 2^53).
 *
 * 2. `date` columns are materialised as JS Dates at *process-local* midnight.
 *    Serialising that to ISO shifts it back a day whenever the server runs west
 *    of UTC, so a record dated 2026-11-29 becomes key "2026-11-28": worked
 *    Sundays lose their incentive and December attendance leaks into the November
 *    payslip. Casting to text emits the stored calendar date verbatim, so the
 *    value no longer depends on the host timezone (AGENTS.md rule 5).
 *
 * Absolute instants (clock_in_at, clock_out_at, early_leave_approved_at) are
 * deliberately left as timestamptz: they are points in time, not calendar dates,
 * so ISO-UTC round-tripping is correct for them.
 */

export const EMPLOYEE_COLUMNS = `
  id::float8 AS id,
  username,
  name,
  phone,
  email,
  emergency_phone AS "emergencyPhone",
  bank_name AS "bankName",
  bank_account AS "bankAccount",
  job_title AS role,
  monthly_salary::float8 AS monthly,
  holiday_incentive::float8 AS "holidayIncentive",
  work_start AS "workStart",
  work_end AS "workEnd",
  break_minutes AS "breakMinutes",
  work_days AS "workDays",
  status`;

export const ATTENDANCE_COLUMNS = `
  employee_id::float8 AS "employeeId",
  work_date::text AS date,
  clock_in AS "in",
  clock_out AS "out",
  clock_in_at AS "inAt",
  clock_out_at AS "outAt",
  overtime_status AS "overtimeStatus",
  overtime_confirmed_date::text AS "overtimeConfirmedDate",
  photo,
  location,
  coords,
  early_leave_reason AS "earlyLeaveReason",
  early_leave_approved_by AS "earlyLeaveApprovedBy",
  early_leave_approved_at AS "earlyLeaveApprovedAt"`;

export const REQUEST_COLUMNS = `
  r.id::float8 AS id,
  e.name,
  r.kind,
  r.request_date::text AS date,
  r.note,
  r.status,
  r.employee_id::float8 AS "employeeId"`;

export const PAYROLL_COLUMNS = `
  employee_id::float8 AS "employeeId",
  payroll_month AS month,
  options`;