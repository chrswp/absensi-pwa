import { neon } from "@neondatabase/serverless";

/**
 * Env values are normalized because systemd/Docker env files frequently keep the
 * surrounding quotes (`DATABASE_URL="postgres://..."`). Vite's --env-file strips
 * them, so the same file behaves differently depending on how the server starts,
 * and neon() fails with an opaque "not a valid URL". Strip quotes up front and
 * fail loudly with an actionable message when the variable is absent.
 */
const raw = process.env.DATABASE_URL ?? "";
const url = raw.trim().replace(/^["']|["']$/g, "");

if (!url) {
  throw new Error(
    "DATABASE_URL tidak disetel. Tambahkan koneksi Neon pada environment server (mis. unit systemd) sebelum menjalankan aplikasi.",
  );
}

export const sql = neon(url);
