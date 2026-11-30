import { defineHandler } from "nitro";
import { sql } from "../../utils/db";
import { currentUser } from "../../utils/local-auth";
import { assertSchema } from "../../utils/schema";
import { ATTENDANCE_COLUMNS, EMPLOYEE_COLUMNS, PAYROLL_COLUMNS, REQUEST_COLUMNS } from "../../utils/projections";

export default defineHandler(async (event) => {
  // The auth middleware already resolved the session for /api/* routes; currentUser
  // prefers that value and falls back to the cookie, so the session is resolved
  // once per request instead of once per route.
  const user = await currentUser(event);

  event.res.headers.set("cache-control", "no-store, no-cache, must-revalidate");
  event.res.headers.set("pragma", "no-cache");

  // Fail with a precise, actionable message rather than a bare 500 when the
  // database has not been migrated to the version this code expects.
  await assertSchema();

  const { id, username, name, role } = user;

  // sql.query (not the tagged template) is used throughout because the column
  // projection is a SQL fragment, not a bindable value. Interpolating it into
  // sql`...` would send it as $1 and return a literal string instead of columns.
  if (role === "Admin") {
    const [employees, attendance, requests, payroll] = await Promise.all([
      sql.query(`SELECT ${EMPLOYEE_COLUMNS} FROM employees ORDER BY id`),
      sql.query(`SELECT ${ATTENDANCE_COLUMNS} FROM attendance_records`),
      sql.query(
        `SELECT ${REQUEST_COLUMNS} FROM employee_requests r JOIN employees e ON e.id = r.employee_id ORDER BY r.created_at DESC`,
      ),
      sql.query(`SELECT ${PAYROLL_COLUMNS} FROM payroll_adjustments`),
    ]);
    return { user: { id, username, name, role }, employees, attendance, requests, payroll };
  }

  const employees = await sql.query(
    `SELECT ${EMPLOYEE_COLUMNS} FROM employees WHERE lower(username) = $1`,
    [username],
  );
  const employee = employees[0];
  if (!employee) {
    return { user: { id, username, name, role }, employees: [], attendance: [], requests: [], payroll: [] };
  }

  const [attendance, requests, payroll] = await Promise.all([
    sql.query(`SELECT ${ATTENDANCE_COLUMNS} FROM attendance_records WHERE employee_id = $1`, [employee.id]),
    sql.query(
      `SELECT ${REQUEST_COLUMNS} FROM employee_requests r JOIN employees e ON e.id = r.employee_id WHERE r.employee_id = $1 ORDER BY r.created_at DESC`,
      [employee.id],
    ),
    sql.query(`SELECT ${PAYROLL_COLUMNS} FROM payroll_adjustments WHERE employee_id = $1`, [employee.id]),
  ]);
  return { user: { id, username, name, role }, employees: [employee], attendance, requests, payroll };
});