import type { NextRequest } from "next/server";
import { ensureSchema, getPool, isDatabaseConfigured } from "./db";

export function getClientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) {
    const first = fwd.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * Serverless-safe Postgres rate limiter (fixed window per key).
 * Prevents withdrawal draining, RPC flooding, and admin login brute-force across Vercel instances.
 */
export async function checkRateLimit(params: {
  key: string;
  limit: number;
  windowSeconds: number;
}): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
  if (!isDatabaseConfigured()) {
    return { allowed: true, remaining: params.limit, retryAfterSeconds: 0 };
  }
  await ensureSchema();
  const pool = getPool();

  const res = await pool.query<{ count: number; retry_after: number }>(
    `INSERT INTO rate_limits (key, count, reset_at)
     VALUES ($1, 1, NOW() + ($2 || ' seconds')::interval)
     ON CONFLICT (key) DO UPDATE SET
       count = CASE
         WHEN rate_limits.reset_at <= NOW() THEN 1
         ELSE rate_limits.count + 1
       END,
       reset_at = CASE
         WHEN rate_limits.reset_at <= NOW() THEN NOW() + ($2 || ' seconds')::interval
         ELSE rate_limits.reset_at
       END
     RETURNING count, GREATEST(0, EXTRACT(EPOCH FROM (reset_at - NOW()))::int) AS retry_after`,
    [params.key, String(params.windowSeconds)]
  );

  const count = Number(res.rows[0]?.count ?? 1);
  const retryAfterSeconds = Number(res.rows[0]?.retry_after ?? params.windowSeconds);
  const allowed = count <= params.limit;
  return {
    allowed,
    remaining: Math.max(0, params.limit - count),
    retryAfterSeconds: allowed ? 0 : retryAfterSeconds,
  };
}
