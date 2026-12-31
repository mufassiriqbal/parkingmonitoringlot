import bcrypt from "bcryptjs";
import { headers } from "next/headers";
import { isSlotAdminEmail } from "@/lib/slot-admin";
import { getUsersCollection, type UserDocument } from "@/lib/mongo";

const BCRYPT_COST = 12;
const DUMMY_HASH = "$2b$12$F8eaP76B/gfZdcJ2wtsq/u3GLqDtFUw3fFlGz4Zxeq0MeOM866NkK";
const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;

const COMMON_PASSWORDS = new Set([
  "password",
  "password123",
  "password1234",
  "1234567890",
  "123456789",
  "qwertyuiop",
  "qwerty12345",
  "letmein1234",
  "admin12345",
  "welcome1234",
]);

const ADMIN_EMAILS = new Set(
  (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean),
);

const globalForRate = globalThis as typeof globalThis & {
  __parkingLoginAttempts?: Map<string, number[]>;
};
const attempts: Map<string, number[]> =
  globalForRate.__parkingLoginAttempts ??
  (globalForRate.__parkingLoginAttempts = new Map());

export function normalizeEmail(s: string): string {
  return s.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isValidPasswordLength(password: string): boolean {
  return password.length >= 10 && password.length <= 128;
}

export function validatePassword(p: string): string | null {
  if (p.length < 10) return "Password must be at least 10 characters.";
  if (!isValidPasswordLength(p) || bcrypt.truncates(p)) {
    return "Password must fit within 72 bytes.";
  }
  if (COMMON_PASSWORDS.has(p.toLowerCase())) {
    return "Choose a less common password.";
  }
  return null;
}

export interface CreateUserInput {
  name: string;
  email: string;
  password: string;
  phone?: string;
}

export type CreateUserResult = { ok: true } | { ok: false; error: string };

export async function createUser({
  name,
  email,
  password,
  phone,
}: CreateUserInput): Promise<CreateUserResult> {
  const normalized = normalizeEmail(email);
  const genericError = "Could not create the account. Try signing in or try again later.";
  if (
    !isValidEmail(normalized) ||
    validatePassword(password) ||
    ADMIN_EMAILS.has(normalized) ||
    isSlotAdminEmail(normalized)
  ) {
    return { ok: false, error: genericError };
  }
  try {
    const users = await getUsersCollection();
    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    const now = new Date();
    await users.insertOne({
      name: name.trim(),
      email: normalized,
      phone: phone?.trim() || null,
      passwordHash,
      role: "viewer",
      provider: "password",
      status: "active",
      createdAt: now,
      lastLoginAt: null,
      consentAt: now,
    });
    return { ok: true };
  } catch {
    return { ok: false, error: genericError };
  }
}

export type VerifyPasswordResult =
  | { ok: true; user: UserDocument }
  | { ok: false; reason: "invalid" | "locked" | "unavailable" };

async function clientIp(): Promise<string> {
  try {
    const requestHeaders = await headers();
    const forwarded = requestHeaders.get("x-forwarded-for");
    if (forwarded) {
      const first = forwarded.split(",")[0]?.trim();
      if (first) return first;
    }
    return requestHeaders.get("x-real-ip")?.trim() || "unknown";
  } catch {
    return "unknown";
  }
}

function activeFailures(key: string, now: number): number[] {
  const cutoff = now - WINDOW_MS;
  const recent = (attempts.get(key) ?? []).filter((time) => time > cutoff);
  attempts.set(key, recent);
  return recent;
}

function recordFailure(key: string, now: number): void {
  const recent = activeFailures(key, now);
  recent.push(now);
  attempts.set(key, recent);
}

export async function verifyPassword(
  email: string,
  password: string,
): Promise<VerifyPasswordResult> {
  const normalized = normalizeEmail(email);
  if (!isValidEmail(normalized) || !isValidPasswordLength(password)) {
    return { ok: false, reason: "invalid" };
  }
  const ip = await clientIp();
  const emailKey = `email:${normalized}`;
  const ipKey = `ip:${ip}`;
  const now = Date.now();

  if (
    activeFailures(emailKey, now).length >= MAX_FAILURES ||
    activeFailures(ipKey, now).length >= MAX_FAILURES
  ) {
    return { ok: false, reason: "locked" };
  }

  let user: UserDocument | null = null;
  try {
    const users = await getUsersCollection();
    user = await users.findOne({ email: normalized });
  } catch {
    return { ok: false, reason: "unavailable" };
  }

  const hash = user?.passwordHash;
  const matches = await bcrypt.compare(
    password,
    typeof hash === "string" && hash ? hash : DUMMY_HASH,
  );
  if (!user || user.status === "disabled" || !hash || !matches) {
    const failedAt = Date.now();
    recordFailure(emailKey, failedAt);
    recordFailure(ipKey, failedAt);
    return { ok: false, reason: "invalid" };
  }

  attempts.delete(emailKey);
  attempts.delete(ipKey);
  return { ok: true, user };
}
