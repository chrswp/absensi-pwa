/**
 * In-process sliding-window limiter for credential endpoints.
 *
 * Passwords are only required to be 6 characters (commit "ubah syarat panjang
 * password cukup 6 character"), and there is no email recovery or MFA, so an
 * unthrottled /api/auth/sign-in is a cheap brute-force target. Six characters
 * over a typical employee password space is enumerable in hours.
 *
 * State is per Node process, which is correct for the single-process Nitro
 * deployment described in AGENTS.md. If the app is ever scaled to several workers
 * or instances, move this into Postgres or Redis so the budget is shared.
 */
interface Bucket { count: number; resetAt: number }

const MAX_ATTEMPTS = 8;
const WINDOW_MS = 5 * 60 * 1000;
const buckets = new Map<string, Bucket>();

function prune() {
  // Only sweep when the map has grown; expired keys are tiny and rare otherwise.
  if (buckets.size < 500) return;
  const now = Date.now();
  for (const [key, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(key);
}

/** Consumes one attempt. Call only for a failed attempt, or before verifying. */
export function consumeAttempt(key: string): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    prune();
    return { allowed: true, retryAfterSeconds: 0 };
  }
  existing.count += 1;
  prune();
  return existing.count > MAX_ATTEMPTS
    ? { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) }
    : { allowed: true, retryAfterSeconds: 0 };
}

/** Clears the budget on a verified credential so successes cost nothing. */
export function clearAttempts(key: string) {
  buckets.delete(key);
}

/**
 * Best available client address. Public HTTPS terminates at Cloudflare and then
 * NGINX, so the socket address is the proxy; the left-most XFF entry is the client.
 * Falls back through the usual forwarded headers before using the socket.
 */
export function clientKey(
  event: { node?: { req?: { socket?: { remoteAddress?: string } } } },
  headerValues: Array<string | undefined>,
  label: string,
) {
  const forwarded = headerValues.find((value) => value && value.length);
  const ip = forwarded ? forwarded.split(",")[0].trim() : (event.node?.req?.socket?.remoteAddress ?? "unknown");
  return `${label}|${ip}`;
}
