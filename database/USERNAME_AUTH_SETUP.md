# Username/password authentication deployment

The app now authenticates usernames locally in Nitro and stores credential and session records in the PostgreSQL database configured by `DATABASE_URL`. Neon Auth is no longer called by the application.

## One-time database migration

Run the migrations listed below against the same Neon database used by `DATABASE_URL`
before deploying a server build that expects them. See "Applying migrations" for the
runner and the current status. These steps create or extend tables; they do not
delete employee or attendance data.

## Applying migrations

Migrations are numbered and idempotent. `000_baseline_schema.sql` defines the
business tables (`employees`, `attendance_records`, `employee_requests`,
`payroll_adjustments`); before it existed those four tables were only ever
ALTER-ed by 002/003 and created nowhere in the repository, so no checkout could
reproduce production. `001` creates the auth tables, `002` adds fulfillment
columns, `003` adds the absolute clock timestamps and overtime confirmation.

```bash
npm run migrate:status   # read-only: what is applied and what is pending
npm run migrate          # apply pending migrations, each in its own transaction
node database/run-migrations.mjs --dry-run   # print the statements without writing
node database/run-migrations.mjs --adopt <file.sql ...>
                         # record migrations a database already satisfies
```

`--status` and `--dry-run` perform no writes whatsoever, including not creating
the bookkeeping table. Use `--adopt` when a database predates this runner and
already satisfies a migration (they are idempotent, but adopting keeps the
recorded history honest about what actually executed).

Applied versions are recorded in `schema_migrations`, so re-running is a no-op.
Each migration executes inside one transaction and rolls back on failure.

Regenerate the baseline after the live schema legitimately changes:

```bash
node database/dump-baseline.mjs   # read-only introspection, writes the .sql file
```

**Status as of 2026-11-30: all four migrations are satisfied on the production
Neon database.** `000`–`002` were adopted, `003` was applied, and
`npm run migrate:status` reports "Nothing to apply." The schema guard in
`server/utils/schema.ts` caches its result for 60 seconds per process, so after
any future migration wait up to a minute or restart Nitro before concluding it
failed.

## Optional: normalise legacy clock strings

Attendance written by older builds stored the `id-ID` locale form of the clock
("21.20", "4.33") instead of `HH:MM`. New clocking is stamped by PostgreSQL as
zero-padded `HH:MM`, and readers accept both forms, so no backfill is required
for correctness. To tidy the stored data, run this after 003 is applied:

```sql
UPDATE attendance_records
   SET clock_in  = to_char(to_timestamp(clock_in, 'HH24:MI'), 'HH24:MI')
 WHERE clock_in ~ '^[0-9]{1,2}\.[0-9]{2}$';
UPDATE attendance_records
   SET clock_out = to_char(to_timestamp(clock_out, 'HH24:MI'), 'HH24:MI')
 WHERE clock_out ~ '^[0-9]{1,2}\.[0-9]{2}$';
```

`to_timestamp` tolerates the dot separator, and the `WHERE` guards keep the
statement idempotent. Verify with `npm run verify:payroll`, which asserts that
every stored clock is already `HH:MM` or empty.


## First Admin account

Temporarily add these variables to the VPS systemd environment file:

```dotenv
NITRO_ADMIN_USERNAME=admin
NITRO_ADMIN_SETUP_TOKEN=replace-with-a-long-random-secret
```

Choose a reserved username and generate a long secret on the VPS, for example with `openssl rand -hex 32`. Restart Nitro, open `/auth/sign-up`, and register that username with a password of at least 6 characters and the setup token. The server grants Admin only if no Admin account exists yet.

After the first Admin registers, remove both variables from the systemd environment file and restart the service. Do not add the token as a `VITE_*` build variable or commit it to Git.

## Employee accounts

The Admin must create an employee profile first and assign its login username. The employee can then register with that username and a password of at least 6 characters. Email on an employee profile is optional contact information and is not used for authentication.

Existing Neon Auth accounts are not imported because the app cannot read their passwords. Each employee must create a local username/password account. Existing employee, attendance, request, and payroll records remain in the database.

Password recovery by email is not available in this username-only setup. A password reset flow for Admins must be provided separately before relying on it operationally.
