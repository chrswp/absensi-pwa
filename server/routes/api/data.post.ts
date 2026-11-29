import { defineHandler } from "nitro";
import { createError, getRequestHeader, readBody } from "nitro/h3";
import { sql } from "../../utils/db";
import { getSessionFromCookie } from "../../utils/local-auth";

type Payload = {
  action?: string;
  employee?: Record<string, unknown>;
  employeeId?: number;
  reason?: string;
  date?: string;
  overtimeDate?: string;
  decision?: string;
  attendance?: Record<string, unknown>;
  kind?: string;
  note?: string;
  status?: string;
  requestId?: number;
  month?: string;
  options?: Record<string, unknown>;
};

export default defineHandler(async (event) => {
  const session = await getSessionFromCookie(getRequestHeader(event, "cookie") ?? null);
  if (!session?.user) throw createError({ statusCode: 401, statusMessage: "Unauthorized" });
  const body = await readBody<Payload>(event);
  const users = await sql`SELECT role FROM local_auth_users WHERE id = ${session.user.id}`;
  const role = users[0]?.role;
  const isAdmin = role === "Admin";
  if (body.action === "create-employee") {
    if (!isAdmin || !body.employee) throw createError({ statusCode: 403, statusMessage: "Admin access required" });
    const e = body.employee;
    const username = String(e.username ?? "").trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw createError({ statusCode: 400, statusMessage: "Username harus 3–32 karakter: huruf, angka, titik, garis bawah, atau tanda hubung." });
    const duplicate = await sql`SELECT id FROM employees WHERE lower(username) = ${username} LIMIT 1`;
    if (duplicate.length) throw createError({ statusCode: 409, statusMessage: "Username sudah digunakan." });
    const rows = await sql`INSERT INTO employees (username, name, phone, email, emergency_phone, bank_name, bank_account, job_title, monthly_salary, holiday_incentive, work_start, work_end, break_minutes, work_days, status) VALUES (${username}, ${String(e.name)}, ${String(e.phone ?? "")}, ${String(e.email ?? "")}, ${String(e.emergencyPhone ?? "")}, ${String(e.bankName ?? "")}, ${String(e.bankAccount ?? "")}, ${String(e.role)}, ${Number(e.monthly)}, ${Number(e.holidayIncentive ?? 0)}, ${String(e.workStart)}, ${String(e.workEnd)}, ${Math.max(0, Math.min(240, Number(e.breakMinutes) || 0))}, ${JSON.stringify(e.workDays)}, 'Aktif') RETURNING id`;
    return { id: rows[0].id };
  }
  if (body.action === "delete-employee") {
    if (!isAdmin || !body.employeeId) throw createError({ statusCode: 403, statusMessage: "Admin access required" });
    const employee = await sql`UPDATE employees SET status = 'Nonaktif' WHERE id = ${body.employeeId} AND lower(status) = 'aktif' RETURNING username`;
    if (!employee.length) throw createError({ statusCode: 404, statusMessage: "Karyawan aktif tidak ditemukan." });
    const accounts = await sql`SELECT id FROM local_auth_users WHERE username = ${String(employee[0].username).toLowerCase()} AND role = 'Karyawan'`;
    if (accounts[0]) {
      await sql`DELETE FROM local_auth_sessions WHERE user_id = ${accounts[0].id}`;
      await sql`DELETE FROM local_auth_users WHERE id = ${accounts[0].id}`;
    }
    return { ok: true };
  }
  if (body.action === "attendance") {
    const employeeId = isAdmin ? Number(body.employeeId) : Number((await sql`SELECT id FROM employees WHERE lower(username) = ${session.user.username}`)[0]?.id);
    if (!employeeId) throw createError({ statusCode: 403, statusMessage: "Employee profile required" });
    const a = body.attendance ?? {};
    await sql`INSERT INTO attendance_records (employee_id, work_date, clock_in, clock_out, clock_in_at, clock_out_at, photo, location, coords) VALUES (${employeeId}, ${body.date!}, ${String(a.in ?? "")}, ${String(a.out ?? "")}, ${a.inAt ? String(a.inAt) : null}, ${a.outAt ? String(a.outAt) : null}, ${String(a.photo ?? "")}, ${String(a.location ?? "")}, ${String(a.coords ?? "")}) ON CONFLICT (employee_id, work_date) DO UPDATE SET clock_in = EXCLUDED.clock_in, clock_out = EXCLUDED.clock_out, clock_in_at = COALESCE(EXCLUDED.clock_in_at, attendance_records.clock_in_at), clock_out_at = COALESCE(EXCLUDED.clock_out_at, attendance_records.clock_out_at), photo = EXCLUDED.photo, location = EXCLUDED.location, coords = EXCLUDED.coords`;
    return { ok: true };
  }
  if (body.action === "overtime-confirmation") {
    if (isAdmin || !body.date || !body.overtimeDate || !["yes", "no"].includes(String(body.decision)) || body.date >= body.overtimeDate) throw createError({ statusCode: 400, statusMessage: "Konfirmasi lembur tidak valid." });
    const employee = await sql`SELECT id FROM employees WHERE lower(username) = ${session.user.username} AND lower(status) = 'aktif' LIMIT 1`;
    const employeeId = Number(employee[0]?.id);
    if (!employeeId) throw createError({ statusCode: 403, statusMessage: "Profil karyawan aktif tidak ditemukan." });
    const attendance = await sql`SELECT clock_in, clock_out, overtime_confirmed_date AS "confirmedDate" FROM attendance_records WHERE employee_id = ${employeeId} AND work_date = ${body.date} LIMIT 1`;
    const item = attendance[0];
    if (!item?.clock_in || item.clock_out) throw createError({ statusCode: 409, statusMessage: "Absensi aktif yang menunggu clock out tidak ditemukan." });
    if (item.confirmedDate && String(item.confirmedDate).slice(0, 10) >= body.overtimeDate) return { ok: true };
    await sql`UPDATE attendance_records SET overtime_status = ${body.decision === "yes" ? "approved" : "declined"}, overtime_confirmed_date = ${body.overtimeDate} WHERE employee_id = ${employeeId} AND work_date = ${body.date}`;
    return { ok: true };
  }
  if (body.action === "approve-early-leave") {
    if (!isAdmin || !body.employeeId || !body.date || String(body.reason ?? "").trim().length < 3) throw createError({ statusCode: 403, statusMessage: "Admin dan alasan persetujuan diperlukan." });
    const rows = await sql`SELECT a.clock_in AS "in", a.clock_out AS "out", e.work_start AS "workStart", e.work_end AS "workEnd", e.break_minutes AS "breakMinutes", e.work_days AS "workDays" FROM attendance_records a JOIN employees e ON e.id = a.employee_id WHERE a.employee_id = ${body.employeeId} AND a.work_date = ${body.date} LIMIT 1`;
    const item = rows[0];
    if (!item || !item.in || !item.out) throw createError({ statusCode: 404, statusMessage: "Absensi clock-in dan clock-out tidak ditemukan." });
    const weekday = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"][new Date(`${body.date}T12:00:00`).getDay()];
    if (!(item.workDays as string[]).includes(weekday)) throw createError({ statusCode: 409, statusMessage: "Hari ini bukan jadwal kerja karyawan." });
    const minutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
    let scheduled = minutes(String(item.workEnd)) - minutes(String(item.workStart));
    if (scheduled < 0) scheduled += 1440;
    scheduled = Math.max(0, scheduled - Number(item.breakMinutes || 0));
    let actual = minutes(String(item.out)) - minutes(String(item.in));
    if (actual < 0) actual += 1440;
    actual = Math.max(0, actual - Number(item.breakMinutes || 0));
    if (scheduled - actual <= 5) throw createError({ statusCode: 409, statusMessage: "Durasi kerja memenuhi jadwal; persetujuan pulang awal tidak diperlukan." });
    await sql`UPDATE attendance_records SET early_leave_reason = ${String(body.reason).trim()}, early_leave_approved_by = ${session.user.username}, early_leave_approved_at = NOW() WHERE employee_id = ${body.employeeId} AND work_date = ${body.date}`;
    return { ok: true };
  }
  if (body.action === "request") {
    const employeeId = Number((await sql`SELECT id FROM employees WHERE lower(username) = ${session.user.username}`)[0]?.id);
    if (!employeeId) throw createError({ statusCode: 403, statusMessage: "Employee profile required" });
    await sql`INSERT INTO employee_requests (employee_id, kind, request_date, note) VALUES (${employeeId}, ${String(body.kind)}, ${body.date!}, ${String(body.note ?? "")})`;
    return { ok: true };
  }
  if (body.action === "approve-request") {
    if (!isAdmin || !body.requestId || !["Disetujui", "Ditolak"].includes(String(body.status))) throw createError({ statusCode: 403, statusMessage: "Admin access required" });
    await sql`UPDATE employee_requests SET status = ${String(body.status)} WHERE id = ${body.requestId}`;
    return { ok: true };
  }
  if (body.action === "payroll") {
    if (!isAdmin || !body.employeeId || !body.month || !body.options) throw createError({ statusCode: 403, statusMessage: "Admin access required" });
    await sql`INSERT INTO payroll_adjustments (employee_id, payroll_month, options) VALUES (${body.employeeId}, ${body.month}, ${JSON.stringify(body.options)}) ON CONFLICT (employee_id, payroll_month) DO UPDATE SET options = EXCLUDED.options`;
    return { ok: true };
  }
  throw createError({ statusCode: 400, statusMessage: "Unknown data action" });
});
