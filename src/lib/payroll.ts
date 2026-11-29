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
const timeToMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

const timestampForJakarta = (date: string, time: string) => Date.parse(`${date}T${time.replace(".", ":")}:00+07:00`);

export function calculateRecordOvertimeHours(date: string, attendance: PayrollAttendance, scheduledEnd: string): number {
  if (!attendance.in || !attendance.out) return 0;
  const startedAt = attendance.inAt ? Date.parse(attendance.inAt) : timestampForJakarta(date, attendance.in);
  let endedAt = attendance.outAt ? Date.parse(attendance.outAt) : timestampForJakarta(date, attendance.out);
  if (!attendance.outAt && endedAt < startedAt) endedAt += 24 * 60 * 60 * 1000;
  const scheduledEndAt = timestampForJakarta(date, scheduledEnd);
  if (endedAt <= scheduledEndAt) return 0;
  const nextMidnight = timestampForJakarta(date, "00:00") + 24 * 60 * 60 * 1000;
  if (endedAt > nextMidnight && attendance.overtimeStatus !== "approved") endedAt = nextMidnight;
  return Math.max(0, (endedAt - scheduledEndAt) / (60 * 60 * 1000));
}

export function calculateFulfillment(
  employee: FulfillmentEmployee,
  attendance: PayrollAttendance & { earlyLeaveApprovedAt?: string | null },
  date: string,
): FulfillmentResult {
  if (!attendance.in) return { state: "not-started", actualMinutes: 0, scheduledMinutes: 0, shortfallMinutes: 0 };
  if (!attendance.out) return { state: "in-progress", actualMinutes: 0, scheduledMinutes: 0, shortfallMinutes: 0 };
  const dayIndex = new Date(`${date}T12:00:00`).getDay();
  const weekday = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"][dayIndex];
  const start = timeToMinutes(employee.workStart);
  let scheduledMinutes = timeToMinutes(employee.workEnd) - start;
  if (scheduledMinutes < 0) scheduledMinutes += 24 * 60;
  scheduledMinutes = Math.max(0, scheduledMinutes - employee.breakMinutes);
  let actualMinutes = attendance.inAt && attendance.outAt
    ? Math.floor((Date.parse(attendance.outAt) - Date.parse(attendance.inAt)) / 60000)
    : timeToMinutes(attendance.out) - timeToMinutes(attendance.in);
  if (!(attendance.inAt && attendance.outAt) && actualMinutes < 0) actualMinutes += 24 * 60;
  actualMinutes = Math.max(0, actualMinutes - employee.breakMinutes);
  if (!employee.workDays.includes(weekday)) return { state: "not-scheduled", actualMinutes, scheduledMinutes, shortfallMinutes: 0 };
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
  basePay: number;
  overtimeHours: number;
  overtimePay: number;
  holidayIncentive: number;
  bonus: number;
  adjustment: number;
  total: number;
};

export function calculateMonthlyPayroll(
  employee: PayrollEmployee,
  records: Record<string, PayrollAttendance>,
  month: string,
  nationalHolidays: string[],
  options: PayrollOptions = defaultPayrollOptions,
): PayrollSummary {
  const dailyRate = employee.monthly / options.dailyDivisor;
  const hourlyRate = employee.monthly / options.overtimeDivisor;
  let attendanceDays = 0;
  let calculatedBasePay = 0;
  let overtimeHours = 0;
  let calculatedHolidayIncentive = 0;

  Object.entries(records).forEach(([key, record]) => {
    const prefix = `${employee.id}-`;
    if (!key.startsWith(prefix) || !record.in || !record.out) return;
    const date = key.slice(prefix.length);
    if (!date.startsWith(month)) return;

    attendanceDays += 1;
    calculatedBasePay += dailyRate;
    const dayOfWeek = new Date(`${date}T12:00:00`).getDay();
    const weekdayNames = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
    const isHoliday = dayOfWeek === 0 || !employee.workDays.includes(weekdayNames[dayOfWeek]) || nationalHolidays.includes(date);
    if (isHoliday) calculatedHolidayIncentive += employee.holidayIncentive;

    overtimeHours += calculateRecordOvertimeHours(date, record, employee.workEnd);
  });

  const basePay = attendanceDays ? options.basePayOverride ?? Math.round(calculatedBasePay) : 0;
  const overtimePay = attendanceDays && options.includeOvertime ? options.overtimePayOverride ?? Math.round(overtimeHours * hourlyRate) : 0;
  const holidayIncentive = attendanceDays && options.includeIncentive ? options.holidayIncentiveOverride ?? calculatedHolidayIncentive : 0;
  const bonus = Number(options.bonusAmount) || 0;
  const adjustment = Number(options.manualAdjustment) || 0;
  return {
    attendanceDays,
    basePay,
    overtimeHours: options.includeOvertime ? overtimeHours : 0,
    overtimePay,
    holidayIncentive,
    bonus,
    adjustment,
    total: basePay + overtimePay + holidayIncentive + bonus + adjustment,
  };
}
