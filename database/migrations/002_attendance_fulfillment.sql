-- Fulfillment uses scheduled shift duration less planned break time.
ALTER TABLE employees
  ADD COLUMN IF NOT EXISTS break_minutes integer NOT NULL DEFAULT 60;

ALTER TABLE attendance_records
  ADD COLUMN IF NOT EXISTS early_leave_reason text,
  ADD COLUMN IF NOT EXISTS early_leave_approved_by text,
  ADD COLUMN IF NOT EXISTS early_leave_approved_at timestamptz;
