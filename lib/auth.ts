import "server-only";
import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { cookies } from "next/headers";
import { sql } from "@/lib/db";

const SESSION_COOKIE = "paysplit_session";
const SESSION_AGE_SECONDS = 60 * 60 * 24 * 30;
const VERIFICATION_AGE_MINUTES = 10;
const RESEND_WAIT_SECONDS = 45;
const KEY_LENGTH = 64;

function authSecret() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET must be at least 32 characters");
  return secret;
}

function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function codeDigest(userId: string, code: string) {
  return createHmac("sha256", authSecret()).update(`${userId}:${code}`).digest("hex");
}

function derive(password: string, salt: Buffer, cost = 16384) {
  return new Promise<Buffer>((resolve, reject) => {
    scryptCallback(password, salt, KEY_LENGTH, { N: cost, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key as Buffer);
    });
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return `scrypt$16384$${salt.toString("hex")}$${key.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string | undefined) {
  if (!stored) {
    await derive(password, Buffer.alloc(16, 7));
    return false;
  }
  const [algorithm, costText, saltText, keyText] = stored.split("$");
  if (algorithm !== "scrypt" || !costText || !saltText || !keyText) return false;
  const expected = Buffer.from(keyText, "hex");
  const actual = await derive(password, Buffer.from(saltText, "hex"), Number(costText));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

export function newVerificationCode() {
  return randomInt(100000, 1000000).toString();
}

export async function consumeRateLimit(scope: string, subject: string, limit: number, windowSeconds: number) {
  const key = digest(`${scope}:${subject}`);
  const [row] = await sql<{ attempts: number }[]>`
    INSERT INTO auth_rate_limits (bucket_key, window_started_at, attempts)
    VALUES (${key}, NOW(), 1)
    ON CONFLICT (bucket_key) DO UPDATE SET
      attempts = CASE
        WHEN auth_rate_limits.window_started_at <= NOW() - (${windowSeconds} * INTERVAL '1 second') THEN 1
        ELSE auth_rate_limits.attempts + 1
      END,
      window_started_at = CASE
        WHEN auth_rate_limits.window_started_at <= NOW() - (${windowSeconds} * INTERVAL '1 second') THEN NOW()
        ELSE auth_rate_limits.window_started_at
      END
    RETURNING attempts
  `;
  return Number(row.attempts) <= limit;
}

export async function storeVerification(userId: string, code: string) {
  await sql`
    INSERT INTO email_verifications (user_id, code_hash, expires_at, resend_after, attempts)
    VALUES (
      ${userId}, ${codeDigest(userId, code)},
      NOW() + (${VERIFICATION_AGE_MINUTES} * INTERVAL '1 minute'),
      NOW() + (${RESEND_WAIT_SECONDS} * INTERVAL '1 second'), 0
    )
    ON CONFLICT (user_id) DO UPDATE SET
      code_hash = EXCLUDED.code_hash,
      expires_at = EXCLUDED.expires_at,
      resend_after = EXCLUDED.resend_after,
      attempts = 0,
      created_at = NOW()
  `;
}

export function matchesVerification(userId: string, code: string, storedHash: string) {
  const expected = Buffer.from(storedHash, "hex");
  const actual = Buffer.from(codeDigest(userId, code), "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export async function issueSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_AGE_SECONDS * 1000);
  await sql`
    INSERT INTO auth_sessions (id, user_id, token_hash, expires_at)
    VALUES (${randomUUID()}, ${userId}, ${digest(token)}, ${expiresAt})
  `;
  return { token, expiresAt };
}

export async function setSessionCookie(token: string, expiresAt: Date) {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie() {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
}

export async function sessionUser(token: string | undefined) {
  if (!token) return null;
  const [user] = await sql<{ id: string; first_name: string; last_name: string; email: string }[]>`
    SELECT u.id, u.first_name, u.last_name, u.email
    FROM auth_sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${digest(token)}
      AND s.expires_at > NOW()
      AND u.email_verified_at IS NOT NULL
    LIMIT 1
  `;
  return user ?? null;
}

export function requestIp(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || "unknown";
}

export function newUserId() {
  return randomUUID();
}

export { SESSION_COOKIE, digest };
