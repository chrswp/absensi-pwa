-- Generated from the live Neon schema by database/dump-baseline.mjs.
-- Creates the business tables the application reads and writes. Migrations 001-003
-- are additive on top of this and use IF NOT EXISTS, so applying them again is safe.
--
-- Before this file existed, database/migrations/ only defined local_auth_users and
-- local_auth_sessions: employees, attendance_records, employee_requests and
-- payroll_adjustments were ALTER-ed by 002/003 but never created anywhere in the
-- repository, so no checkout could reproduce production.

BEGIN;

CREATE TABLE IF NOT EXISTS employees (
  id serial8,
  username text NOT NULL,
  name text NOT NULL,
  phone text,
  email text,
  emergency_phone text,
  bank_name text,
  bank_account text,
  job_title text NOT NULL,
  monthly_salary bigint NOT NULL,
  holiday_incentive bigint NOT NULL DEFAULT 0,
  work_start text NOT NULL DEFAULT '07:00'::text,
  work_end text NOT NULL DEFAULT '17:00'::text,
  work_days jsonb NOT NULL DEFAULT '["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"]'::jsonb,
  status text NOT NULL DEFAULT 'Aktif'::text,
  auth_user_id text,
  break_minutes integer NOT NULL DEFAULT 60,
  CONSTRAINT employees_pkey PRIMARY KEY (id),
  CONSTRAINT employees_username_key UNIQUE (username),
  CONSTRAINT employees_auth_user_id_key UNIQUE (auth_user_id),
  CONSTRAINT employees_monthly_salary_check CHECK ((monthly_salary > 0))
);

CREATE TABLE IF NOT EXISTS attendance_records (
  id serial8,
  employee_id bigint NOT NULL,
  work_date date NOT NULL,
  clock_in text,
  clock_out text,
  photo text,
  location text,
  coords text,
  early_leave_reason text,
  early_leave_approved_by text,
  early_leave_approved_at timestamp with time zone,
  CONSTRAINT attendance_records_pkey PRIMARY KEY (id),
  CONSTRAINT attendance_records_employee_id_work_date_key UNIQUE (employee_id, work_date),
  CONSTRAINT attendance_records_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS employee_requests (
  id serial8,
  employee_id bigint NOT NULL,
  kind text NOT NULL,
  request_date date NOT NULL,
  note text NOT NULL DEFAULT ''::text,
  status text NOT NULL DEFAULT 'Menunggu'::text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT employee_requests_pkey PRIMARY KEY (id),
  CONSTRAINT employee_requests_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS payroll_adjustments (
  id serial8,
  employee_id bigint NOT NULL,
  payroll_month text NOT NULL,
  options jsonb NOT NULL,
  CONSTRAINT payroll_adjustments_pkey PRIMARY KEY (id),
  CONSTRAINT payroll_adjustments_employee_id_payroll_month_key UNIQUE (employee_id, payroll_month),
  CONSTRAINT payroll_adjustments_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
);


COMMIT;
