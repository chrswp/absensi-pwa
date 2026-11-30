import { defineHandler } from "nitro";
import { createError, getRequestHeader, readBody, setHeader } from "nitro/h3";
import { sql } from "../../../utils/db";
import { createSession, normalizeUsername, sessionCookie, verifyPassword } from "../../../utils/local-auth";
import { clientKey, clearAttempts, consumeAttempt } from "../../../utils/rate-limit";

export default defineHandler(async (event) => {
  const body = await readBody<{ username?: string; password?: string }>(event);
  const username = normalizeUsername(String(body?.username ?? ""));
  const password = String(body?.password ?? "");
  if (!username || !password) throw createError({ statusCode: 400, statusMessage: "Masukkan username dan password." });

  // Brute-force budget. Passwords only need 6 characters, there is no MFA, and
  // there is no email recovery, so an unthrottled sign-in is cheap to enumerate.
  const key = `${clientKey(event, [
    getRequestHeader(event, "cf-connecting-ip"),
    getRequestHeader(event, "x-real-ip"),
    getRequestHeader(event, "x-forwarded-for"),
  ], "signin")}|${username}`;
  const attempt = consumeAttempt(key);
  if (!attempt.allowed) {
    setHeader(event, "retry-after", String(attempt.retryAfterSeconds));
    throw createError({
      statusCode: 429,
      statusMessage: `Terlalu banyak percobaan login. Coba lagi dalam ${attempt.retryAfterSeconds} detik.`,
    });
  }

  const rows = await sql`SELECT id, username, name, role, password_hash FROM local_auth_users WHERE username = ${username} LIMIT 1`;
  const account = rows[0];
  const passwordMatches = account ? await verifyPassword(password, String(account.password_hash)) : false;
  if (!account || !passwordMatches) throw createError({ statusCode: 401, statusMessage: "Username atau password salah." });
  clearAttempts(key);
  if (account.role === "Karyawan") {
    const employees = await sql`SELECT id FROM employees WHERE lower(username) = ${username} AND lower(status) = 'aktif' LIMIT 1`;
    if (!employees.length) throw createError({ statusCode: 403, statusMessage: "Akun karyawan ini sudah tidak aktif. Hubungi Admin." });
  }
  const token = await createSession(String(account.id));
  event.res.headers.set("set-cookie", sessionCookie(token));
  event.res.headers.set("cache-control", "no-store");
  return { session: { user: { id: account.id, username: account.username, name: account.name, role: account.role } } };
});
