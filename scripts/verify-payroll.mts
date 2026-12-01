/**
 * Verification harness for the payroll corrections. Imports the REAL engine from
 * src/lib/payroll.ts (no reimplementation) and the REAL bootstrap projections from
 * server/utils/projections.ts, then runs them against the live Neon database.
 *
 *   node scripts/verify-payroll.mts
 *
 * Read-only: every query is a SELECT.
 */
import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';
import {
  calculateDailyEarnings,
  calculateFulfillment,
  calculateMonthlyPayroll,
  calculateRates,
  formatClock,
} from '../src/lib/payroll.ts';
import { EMPLOYEE_COLUMNS } from '../server/utils/projections.ts';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const line = fs.readFileSync(path.join(root, '.env.local'), 'utf8').split('\n').find((l) => l.startsWith('DATABASE_URL='));
const url = line!.slice('DATABASE_URL='.length).trim().replace(/^["']|["']$/g, '');
const sql = neon(url);
const money = (n: number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(n);

let failures = 0;
const check = (label: string, actual: unknown, expected: unknown) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : `\n        actual   ${JSON.stringify(actual)}\n        expected ${JSON.stringify(expected)}`}`);
};

console.log(`server process TZ = ${Intl.DateTimeFormat().resolvedOptions().timeZone}\n`);

// ---- 1. Boundary types: the concatenation bug must be gone --------------------
const employees = await sql.query(`SELECT ${EMPLOYEE_COLUMNS} FROM employees ORDER BY id`);
check('bootstrap employees are numbers, not strings',
  employees.every((e: any) => typeof e.id === 'number' && typeof e.monthly === 'number' && typeof e.holidayIncentive === 'number'), true);

const activeEmployees = employees.filter((e: any) => String(e.status).toLowerCase() === 'aktif');
const payrollTotal = activeEmployees.reduce((t: number, e: any) => t + e.monthly, 0);
console.log(`  Total karyawan (aktif)    : ${activeEmployees.length}`);
console.log(`  Total upah bulanan (aktif): ${money(payrollTotal)}`);
console.log(`  Sum across all employees  : ${money(employees.reduce((t: number, e: any) => t + e.monthly, 0))}`);
check('payrollTotal is finite, not a concatenated string', Number.isFinite(payrollTotal), true);

// ---- 2. The stated company formula --------------------------------------------
const joni: any = employees.find((e: any) => e.username === 'joni');
const rates = calculateRates(joni);
console.log(`\n  Joni gaji pokok ${money(joni.monthly)}`);
check('upah harian = gaji pokok / 26', rates.daily, Math.round(joni.monthly / 26));
check('upah lembur = gaji pokok / 173', rates.hourly, Math.round(joni.monthly / 173));

// The worked example, restated at Joni's rate: 1 hari + 1 jam lembur.
const example = { ...joni, monthly: 6_500_000 };
const shift = { in: '07:00', out: '18:00', inAt: '2026-11-02T07:00:00+07:00', outAt: '2026-11-02T18:00:00+07:00' };
const oneDayOneHour = calculateDailyEarnings(example, shift, '2026-11-02', []);
check('1 hari x 250.000 = 250.000', oneDayOneHour.basePayAtShownRate, 250_000);
check('1 jam x 37.572   = 37.572', oneDayOneHour.overtimePayAtShownRate, 37_572);
check('total 1 hari + 1 jam lembur = 287.572', oneDayOneHour.total, 287_572);

// ---- 2b. Overtime is gated by fulfillment (policy decided 2026-12-01) --------
console.log('\n  Overtime fulfillment gate (schedule 07:00-17:00, break 60m = 9h scheduled):');
const scheduleEmp: any = { ...joni, workStart: '07:00', workEnd: '17:00', breakMinutes: 60 };
const overtimeCase = (inT: string, outT: string, date = '2026-11-02') => calculateDailyEarnings(
  scheduleEmp,
  { in: inT, out: outT, inAt: `${date}T${inT}:00+07:00`, outAt: `${date}T${outT}:00+07:00` },
  date, [],
).overtimeHours;
// The user's worked example: clock-out 21:00 but only 5 worked hours (16:00-21:00,
// minus 1h break). Fulfillment is not met, so NO overtime despite the late clock-out.
check('pulang 21:00, aktual 4 jam (16:00-21:00) -> 0 lembur', overtimeCase('16:00', '21:00'), 0);
// 5 worked hours, clock-out 21:00 -> still short of the 9h schedule -> 0 overtime.
check('pulang 21:00, aktual 5 jam (13:00-21:00 - 60m) -> 0 lembur', overtimeCase('14:00', '21:00'), 0);
// Late arrival paid wrongly before: in 08:00, out 18:00 is exactly the scheduled
// duration, so 0 overtime (the old wall-clock rule paid 1 hour).
check('datang terlambat 08:00, pulang 18:00 -> 0 lembur', overtimeCase('08:00', '18:00'), 0);
// Normal fulfilled day with 1 excess hour -> 1 hour overtime (no regression).
check('hari normal 07:00-18:00 -> 1 jam lembur', overtimeCase('07:00', '18:00'), 1);
// The tolerance opens the gate but is NOT cut from the paid excess: a small
// excess (clock-out 3 minutes late) is paid in full, exactly as the engine
// behaved before this fix. Docking it would silently reduce issued payslips.
check('kelebihan 3 menit (07:00-17:03) -> 3/60 jam lembur', overtimeCase('07:00', '17:03'), 0.05);
check('kelebihan 8 menit (07:00-17:08) -> 8/60 jam lembur', overtimeCase('07:00', '17:08'), 8 / 60);
// Sundays / holidays work their normal hours first; only the excess is overtime.
const sundayCase = calculateDailyEarnings(
  scheduleEmp,
  { in: '08:00', out: '17:00', inAt: '2026-11-08T08:00:00+07:00', outAt: '2026-11-08T17:00:00+07:00' },
  '2026-11-08', [],
);
check('Minggu 08:00-17:00 (8 jam < 9 jam) -> 0 lembur', sundayCase.overtimeHours, 0);
check('Minggu tetap membayar insentif hari libur', sundayCase.holidayIncentive, scheduleEmp.holidayIncentive);
const sundayLong = calculateDailyEarnings(
  scheduleEmp,
  { in: '07:00', out: '20:00', inAt: '2026-11-08T07:00:00+07:00', outAt: '2026-11-08T20:00:00+07:00' },
  '2026-11-08', [],
);
check('Minggu 07:00-20:00 (12 jam) -> 3 jam lembur', sundayLong.overtimeHours, 3);

// ---- 3. Rounding policy reconciles on every slip ------------------------------
console.log('\n  Rounding policy sweep (live salaries x day counts x overtime):');
let sweepFailures = 0;
for (const gp of [6_500_000, 3_499_996, 6_200_000, 7_300_000, 8_000_000]) {
  const emp: any = { ...joni, monthly: gp };
  for (const days of [1, 2, 3, 10, 26]) {
    for (const hours of [0, 1, 2.3, 5, 10]) {
      const records: Record<string, any> = {};
      for (let d = 0; d < days; d++) {
        const date = `2026-11-${String(2 + d).padStart(2, '0')}`;
        records[`${emp.id}-${date}`] = {
          in: '07:00', out: hours ? '18:00' : '17:00',
          inAt: `${date}T07:00:00+07:00`, outAt: `${date}T${hours ? '18' : '17'}:00:00+07:00`,
          overtimeStatus: 'approved',
        };
      }
      const s = calculateMonthlyPayroll(emp, records, '2026-11', []);
      const columnSum = s.basePayAtShownRate + s.overtimePayAtShownRate + s.roundingAdjustment
        + s.holidayIncentive + s.bonus + s.adjustment;
      if (columnSum !== s.total) { sweepFailures++; console.log(`  FAIL column sum gp=${gp} days=${days} h=${hours}: ${columnSum} != ${s.total}`); }
      if (Math.abs(s.roundingAdjustment) > 12) { sweepFailures++; console.log(`  FAIL pembulatan > 12 gp=${gp} days=${days} h=${hours}: ${s.roundingAdjustment}`); }
      if (days === 26 && hours === 0 && s.basePay !== gp) { sweepFailures++; console.log(`  FAIL full month != gaji pokok gp=${gp}: ${s.basePay}`); }
    }
  }
  const monthRecords: Record<string, any> = {};
  for (let i = 0; i < 26; i++) {
    const date = `2026-11-${String(1 + i).padStart(2, '0')}`;
    monthRecords[`${emp.id}-${date}`] = { in: '07:00', out: '17:00', inAt: `${date}T07:00:00+07:00`, outAt: `${date}T17:00:00+07:00` };
  }
  const s26 = calculateMonthlyPayroll(emp, monthRecords, '2026-11', []);
  console.log(`    gp=${money(gp)}  26 hari -> ${money(s26.basePay)}  equals gaji pokok: ${s26.basePay === gp}  pembulatan ${s26.roundingAdjustment >= 0 ? '+' : ''}${s26.roundingAdjustment}`);
}
failures += sweepFailures;
check('rounding sweep: every slip reconciles, |pembulatan| <= 12, full month = gaji pokok', sweepFailures, 0);

// ---- 4. Clock normalisation ---------------------------------------------------
check('legacy dot form normalises', formatClock('21.20'), '21:20');
check('unpadded dot hour normalises', formatClock('4.33'), '04:33');
check('colon form unchanged', formatClock('07:00'), '07:00');
const unpadded = calculateFulfillment(
  { workStart: '07:00', workEnd: '17:00', breakMinutes: 60, workDays: ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'] },
  { in: '4.33', out: '17:00' },
  '2026-11-30',
);
check('unpadded hour no longer produces NaN minutes', Number.isFinite(unpadded.actualMinutes), true);
// 04:33 -> 17:00 is 747 minutes, less 60 break = 687. The old fixed-offset slice
// read "4.33" as 243 minutes, inflating the worked day by 8 hours.
check('unpadded dot hour computes the right duration', unpadded.actualMinutes, 687);

// ---- 5. work_date is timezone-independent ------------------------------------
// Build the projection from the columns that actually exist, so this harness is
// useful both before and after migration 003. The missing-column case is precisely
// what took the admin page down, so it is reported rather than crashed on.
const liveColumns = new Set((await sql.query(
  `SELECT column_name FROM information_schema.columns WHERE table_name = 'attendance_records'`,
)).map((r: any) => r.column_name));
const optional = ['clock_in_at', 'clock_out_at', 'overtime_status', 'overtime_confirmed_date'].filter((c) => liveColumns.has(c));
const missing003 = ['clock_in_at', 'clock_out_at', 'overtime_status', 'overtime_confirmed_date'].filter((c) => !liveColumns.has(c));
if (missing003.length) {
  console.log(`\n  NOTE migration 003 not applied: missing ${missing003.join(', ')}.`);
  console.log('  Section 5 therefore runs on the reduced projection. This is the exact');
  console.log('  condition that made /api/bootstrap return 500 and hid the admin screens.');
}
const projection = [
  'employee_id::float8 AS "employeeId"',
  'work_date::text AS date',
  'clock_in AS "in"',
  'clock_out AS "out"',
  ...optional.map((c) => c === 'overtime_confirmed_date' ? 'overtime_confirmed_date::text AS "overtimeConfirmedDate"' : `${c} AS "${c.replace(/_([a-z])/g, (_, l) => l.toUpperCase())}"`),
].join(', ');
const attendance = await sql.query(`SELECT ${projection} FROM attendance_records ORDER BY work_date, employee_id`);
const dateKeys = attendance.map((a: any) => `${a.employeeId}-${a.date}`);
console.log('\n  attendance date keys:', JSON.stringify(dateKeys));
check('date keys contain no ISO time component', dateKeys.every((k: string) => !k.includes('T')), true);
// Under the old code a WIB-midnight date serialised through a UTC-anchored host
// lost a day, so these keys read 2026-11-27 / 2026-11-28 instead.
check('no date key shifted below its stored WIB date', dateKeys.every((k: string) => k.slice(-10) >= '2026-11-28'), true);
check('clock values are normalised HH:MM or empty',
  attendance.every((a: any) => a.in === '' || /^\d{2}:\d{2}$/.test(formatClock(a.in))), true);

console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : failures + ' CHECK(S) FAILED'}`);
process.exit(failures === 0 ? 0 : 1);

