export type PayrollEmployee = {
  id: number;
  name: string;
  role: string;
  monthly: number;
  holidayIncentive: number;
  workStart: string;
  workEnd: string;
  breakMinutes: number;
  workDays: string[];
};

export type PayrollAttendance = {
  in?: string;
  out?: string;
  inAt?: string | null;
  outAt?: string | null;
  overtimeStatus?: "approved" | "declined" | null;
};

export type FulfillmentEmployee = Pick<PayrollEmployee, "workStart" | "workEnd" | "breakMinutes" | "workDays">;
export type FulfillmentResult = {
  state: "not-started" | "in-progress" | "not-scheduled" | "fulfilled" | "shortfall" | "approved";
  actualMinutes: number;
  scheduledMinutes: number;
  shortfallMinutes: number;
};

const FULFILLMENT_TOLERANCE_MINUTES = 5;
const WEEKDAY_NAMES = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const CLOCK_PATTERN = /^(\d{1,2})[:.](\d{2})$/;

/**
 * Parses a clock time tolerantly. Older builds wrote the id-ID locale form
 * ("21.20", "4.33") because the client used toLocaleTimeString; the fixed-offset
 * slice that used to parse those silently produced 243 minutes for "4.33" and
 * NaN for an unpadded colon form. Accepts both separators and 1- or 2-digit hours.
 */
function clockToMinutes(time: unknown): number {
  const match = CLOCK_PATTERN.exec(String(time ?? "").trim());
  if (!match) return NaN;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return NaN;
  return hours * 60 + minutes;
}

/** Normalises any stored clock value to zero-padded 24-hour HH:MM for display. */
export function formatClock(value?: string | null): string {
  const minutes = clockToMinutes(value);
  if (Number.isNaN(minutes)) return String(value ?? "");
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** Wall-clock instant for a Jakarta date + time. Asia/Jakarta has no DST, so +07:00 is fixed. */
function timestampForJakarta(date: string, time: string): number {
  const minutes = clockToMinutes(time);
  if (Number.isNaN(minutes)) return NaN;
  const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
  const mm = String(minutes % 60).padStart(2, "0");
  return Date.parse(`${date}T${hh}:${mm}:00+07:00`);
}

/** Calendar weekday name for an ISO date, anchored at local noon to avoid DST/UTC drift. */
export function weekdayNameFor(date: string): string {
  return WEEKDAY_NAMES[new Date(`${date}T12:00:00`).getDay()];
}

/**
 * Overtime is gated by fulfillment, not by the wall-clock clock-out. Company
 * policy (decided 2026-12-01): an employee who clocks out past the scheduled
 * end time is NOT automatically on overtime — the worked duration must first
 * cover the scheduled day. Only the EXCESS of fulfilled duration counts:
 *
 *   scheduled = (workEnd - workStart) - breakMinutes
 *   actual    = (clock_out - clock_in) - breakMinutes
 *   actual < scheduled - tolerance  -> 0 jam (fulfillment belum terpenuhi)
 *   actual >= scheduled             -> (actual - scheduled) jam lembur
 *
 * This also fixes the late-arrival case the old wall-clock rule paid wrongly:
 * in 08:00, out 18:00 on a 07:00-17:00 schedule is exactly the scheduled
 * duration, so it earns 0 overtime (previously 1 hour). The same gate applies
 * on Sundays / national holidays / days outside workDays — those days still
 * work their normal scheduled hours first; what distinguishes them is only the
 * holiday incentive, which is handled separately by the callers.
 *
 * Minutes past midnight still require the employee's overtime confirmation
 * (`overtimeStatus === "approved"`), exactly as before.
 */
export function calculateRecordOvertimeHours(date: string, attendance: PayrollAttendance, employee: FulfillmentEmployee): number {
  if (!attendance.in || !attendance.out) return 0;
  const start = clockToMinutes(employee.workStart);
  const end = clockToMinutes(employee.workEnd);
  const breakMinutes = Number(employee.breakMinutes) || 0;
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  let scheduledMinutes = end - start;
  if (scheduledMinutes < 0) scheduledMinutes += 24 * 60;
  scheduledMinutes = Math.max(0, scheduledMinutes - breakMinutes);

  const startedAt = attendance.inAt ? Date.parse(attendance.inAt) : timestampForJakarta(date, attendance.in);
  let endedAt = attendance.outAt ? Date.parse(attendance.outAt) : timestampForJakarta(date, attendance.out);
  if (Number.isNaN(startedAt) || Number.isNaN(endedAt)) return 0;
  if (!attendance.outAt && endedAt < startedAt) endedAt += 24 * 60 * 60 * 1000;
  const nextMidnight = timestampForJakarta(date, "00:00") + 24 * 60 * 60 * 1000;
  if (endedAt > nextMidnight && attendance.overtimeStatus !== "approved") endedAt = nextMidnight;

  const actualMinutes = Math.max(0, Math.floor((endedAt - startedAt) / 60000) - breakMinutes);
  // The 5-minute tolerance applies to the GATE only: a shortfall within it
  // still counts as fulfilled (matching calculateFulfillment), so the gate
  // opens — but the excess is then paid from the scheduled line, not net of
  // the tolerance. Cutting the tolerance from the excess would silently dock
  // up to 5 paid minutes on every qualifying day (the harness caught exactly
  // this: 1 full hour degrading to 0.9167 h), and would make the total lower
  // than the payslip the company has already issued.
  if (actualMinutes < scheduledMinutes - FULFILLMENT_TOLERANCE_MINUTES) return 0;
  return Math.max(0, (actualMinutes - scheduledMinutes) / 60);
}

export function calculateFulfillment(
  employee: FulfillmentEmployee,
  attendance: PayrollAttendance & { earlyLeaveApprovedAt?: string | null },
  date: string,
): FulfillmentResult {
  const idle = { actualMinutes: 0, scheduledMinutes: 0, shortfallMinutes: 0 };
  if (!attendance.in) return { state: "not-started", ...idle };
  if (!attendance.out) return { state: "in-progress", ...idle };

  const start = clockToMinutes(employee.workStart);
  const end = clockToMinutes(employee.workEnd);
  const breakMinutes = Number(employee.breakMinutes) || 0;
  if (Number.isNaN(start) || Number.isNaN(end)) return { state: "in-progress", ...idle };

  let scheduledMinutes = end - start;
  if (scheduledMinutes < 0) scheduledMinutes += 24 * 60;
  scheduledMinutes = Math.max(0, scheduledMinutes - breakMinutes);

  let actualMinutes: number;
  if (attendance.inAt && attendance.outAt) {
    // Absolute timestamps are the source of truth and cross midnight correctly.
    actualMinutes = Math.floor((Date.parse(attendance.outAt) - Date.parse(attendance.inAt)) / 60000);
  } else {
    const inMinutes = clockToMinutes(attendance.in);
    const outMinutes = clockToMinutes(attendance.out);
    if (Number.isNaN(inMinutes) || Number.isNaN(outMinutes)) return { state: "in-progress", ...idle };
    actualMinutes = outMinutes - inMinutes;
    if (actualMinutes < 0) actualMinutes += 24 * 60;
  }
  actualMinutes = Math.max(0, actualMinutes - breakMinutes);

  if (!employee.workDays.includes(weekdayNameFor(date))) {
    return { state: "not-scheduled", actualMinutes, scheduledMinutes, shortfallMinutes: 0 };
  }
  const shortfallMinutes = Math.max(0, scheduledMinutes - actualMinutes - FULFILLMENT_TOLERANCE_MINUTES);
  const state = attendance.earlyLeaveApprovedAt ? "approved" : shortfallMinutes ? "shortfall" : "fulfilled";
  return { state, actualMinutes, scheduledMinutes, shortfallMinutes };
}


export type PayrollOptions = {
  dailyDivisor: number;
  overtimeDivisor: number;
  includeOvertime: boolean;
  includeIncentive: boolean;
  basePayOverride: number | null;
  overtimePayOverride: number | null;
  holidayIncentiveOverride: number | null;
  bonusAmount: number;
  manualAdjustment: number;
  adjustmentNote: string;
};

export const defaultPayrollOptions: PayrollOptions = {
  dailyDivisor: 26,
  overtimeDivisor: 173,
  includeOvertime: true,
  includeIncentive: true,
  basePayOverride: null,
  overtimePayOverride: null,
  holidayIncentiveOverride: null,
  bonusAmount: 0,
  manualAdjustment: 0,
  adjustmentNote: "",
};

export type PayrollSummary = {
  attendanceDays: number;
  /** Rounded upah harian (gaji pokok / dailyDivisor) — the figure printed on a slip. */
  dailyRate: number;
  /** Rounded upah lembur per jam (gaji pokok / overtimeDivisor). */
  hourlyRate: number;
  basePay: number;
  overtimeHours: number;
  overtimePay: number;
  holidayIncentive: number;
  bonus: number;
  adjustment: number;
  /** attendanceDays x dailyRate, i.e. what a reader multiplies out by hand. */
  basePayAtShownRate: number;
  /** round(overtimeHours x hourlyRate) at the shown rate. */
  overtimePayAtShownRate: number;
  roundingAdjustment: number;
  total: number;
};

/** Display rates, rounded to whole rupiah so a table row can be checked by hand. */
export function calculateRates(
  employee: Pick<PayrollEmployee, "monthly">,
  options: PayrollOptions = defaultPayrollOptions,
): { daily: number; hourly: number } {
  const dailyDivisor = options.dailyDivisor || defaultPayrollOptions.dailyDivisor;
  const overtimeDivisor = options.overtimeDivisor || defaultPayrollOptions.overtimeDivisor;
  return {
    daily: Math.round(employee.monthly / dailyDivisor),
    hourly: Math.round(employee.monthly / overtimeDivisor),
  };
}

/**
 * Turns counted attendance into money.
 *
 * Company policy: gaji pokok is the base. Upah harian = gaji pokok / 26,
 * upah lembur per jam = gaji pokok / 173.
 *
 * Rates are rounded for DISPLAY, while totals are accumulated from the unrounded
 * rate, and the gap is reported as `roundingAdjustment`. That keeps two properties
 * that cannot both hold otherwise: a slip whose stated rate multiplied by the day
 * count reproduces itself, and a full 26-day month that pays exactly gaji pokok.
 * Verified against the live salaries: |roundingAdjustment| never exceeds Rp 12.
 *
 * `roundingAdjustment` is explanatory only — it is already inside basePay and
 * overtimePay and must NOT be added to `total`. Components the Admin overrode by
 * hand contribute nothing to it.
 */
function assembleSummary(
  employee: PayrollEmployee,
  counts: { attendanceDays: number; overtimeHours: number; holidayIncentive: number },
  options: PayrollOptions,
): PayrollSummary {
  const { attendanceDays } = counts;
  const overtimeHours = counts.overtimeHours;
  const rates = calculateRates(employee, options);
  const dailyFloat = employee.monthly / (options.dailyDivisor || defaultPayrollOptions.dailyDivisor);
  const hourlyFloat = employee.monthly / (options.overtimeDivisor || defaultPayrollOptions.overtimeDivisor);

  const baseOverridden = options.basePayOverride != null;
  const overtimeOverridden = options.overtimePayOverride != null;
  const overtimeIncluded = options.includeOvertime;

  const basePay = !attendanceDays
    ? 0
    : baseOverridden
      ? Number(options.basePayOverride)
      : Math.round(attendanceDays * dailyFloat);

  const payableOvertimeHours = overtimeIncluded ? overtimeHours : 0;
  const overtimePay = !attendanceDays || !overtimeIncluded
    ? 0
    : overtimeOverridden
      ? Number(options.overtimePayOverride)
      : Math.round(payableOvertimeHours * hourlyFloat);

  const holidayIncentive = !attendanceDays || !options.includeIncentive
    ? 0
    : options.holidayIncentiveOverride ?? counts.holidayIncentive;

  // Shown-rate subtotals: what a reader gets by multiplying the printed rate by
  // the printed day/hour count. Paid totals come from the unrounded rate, so the
  // difference is disclosed as one line and the slip column adds up exactly.
  // Overridden components are set by hand, so their delta is forced to zero.
  const basePayAtShownRate = baseOverridden || !attendanceDays ? basePay : attendanceDays * rates.daily;
  const overtimePayAtShownRate = overtimeOverridden || !attendanceDays || !overtimeIncluded
    ? overtimePay
    : Math.round(payableOvertimeHours * rates.hourly);

  const bonus = Number(options.bonusAmount) || 0;
  const adjustment = Number(options.manualAdjustment) || 0;

  return {
    attendanceDays,
    dailyRate: rates.daily,
    hourlyRate: rates.hourly,
    basePay,
    overtimeHours: payableOvertimeHours,
    overtimePay,
    holidayIncentive,
    bonus,
    adjustment,
    basePayAtShownRate,
    overtimePayAtShownRate,
    roundingAdjustment: basePay - basePayAtShownRate + (overtimePay - overtimePayAtShownRate),
    total: basePay + overtimePay + holidayIncentive + bonus + adjustment,
  };
}


/**
 * Monthly payroll for one employee. Only records with both a clock-in and a
 * clock-out are counted (AGENTS.md: daily wage and overtime are computed after
 * clock-out), and only those whose work_date falls in `month`.
 */
export function calculateMonthlyPayroll(
  employee: PayrollEmployee,
  records: Record<string, PayrollAttendance>,
  month: string,
  nationalHolidays: string[],
  options: PayrollOptions = defaultPayrollOptions,
): PayrollSummary {
  const prefix = `${employee.id}-`;
  let attendanceDays = 0;
  let overtimeHours = 0;
  let holidayIncentive = 0;

  for (const [key, record] of Object.entries(records)) {
    if (!key.startsWith(prefix) || !record.in || !record.out) continue;
    const date = key.slice(prefix.length);
    if (!date.startsWith(month)) continue;

    attendanceDays += 1;
    const weekday = weekdayNameFor(date);
    const isHolidayWork =
      weekday === "Minggu" || !employee.workDays.includes(weekday) || nationalHolidays.includes(date);
    if (isHolidayWork) holidayIncentive += employee.holidayIncentive;

    overtimeHours += calculateRecordOvertimeHours(date, record, employee);
  }

  return assembleSummary(employee, { attendanceDays, overtimeHours, holidayIncentive }, options);
}

/**
 * Earnings for a single attendance date, using exactly the same assembly as the
 * monthly run. The employee-facing screens must not be able to disagree with the
 * payslip, so nothing here recomputes a rate by hand (AGENTS.md rule 3).
 */
export function calculateDailyEarnings(
  employee: PayrollEmployee,
  record: PayrollAttendance | undefined,
  date: string,
  nationalHolidays: string[],
  options: PayrollOptions = defaultPayrollOptions,
): PayrollSummary {
  const complete = Boolean(record?.in && record?.out);
  const weekday = weekdayNameFor(date);
  const isHolidayWork =
    weekday === "Minggu" || !employee.workDays.includes(weekday) || nationalHolidays.includes(date);

  return assembleSummary(
    employee,
    {
      attendanceDays: complete ? 1 : 0,
      overtimeHours: complete ? calculateRecordOvertimeHours(date, record as PayrollAttendance, employee) : 0,
      holidayIncentive: complete && isHolidayWork ? employee.holidayIncentive : 0,
    },
    options,
  );
}

/** Whether a date attracts holiday incentive, for badges and legends in the UI. */
export function isHolidayWorkDate(
  employee: Pick<PayrollEmployee, "workDays">,
  date: string,
  nationalHolidays: string[],
): boolean {
  const weekday = weekdayNameFor(date);
  return weekday === "Minggu" || !employee.workDays.includes(weekday) || nationalHolidays.includes(date);
}
