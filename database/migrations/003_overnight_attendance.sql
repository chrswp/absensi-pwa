-- Preserve the original clock event timestamps so shifts can cross Jakarta midnight.
ALTER TABLE attendance_records
  ADD COLUMN IF NOT EXISTS clock_in_at timestamptz,
  ADD COLUMN IF NOT EXISTS clock_out_at timestamptz,
  ADD COLUMN IF NOT EXISTS overtime_status text,
  ADD COLUMN IF NOT EXISTS overtime_confirmed_date date;
