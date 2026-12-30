import type { NextAuthConfig } from "next-auth";
import Google from "next-auth/providers/google";
import type {
  JWT,
  JWTDecodeParams,
  JWTEncodeParams,
} from "next-auth/jwt";

const AUTH_URL = process.env.AUTH_URL;
const DEFAULT_MAX_AGE = 30 * 24 * 60 * 60;

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

const HS256_HEADER = base64UrlEncode(
  new TextEncoder().encode(JSON.stringify({ alg: "HS256", typ: "JWT" })),
);

async function encodeSessionToken({
  token,
  secret,
  maxAge = DEFAULT_MAX_AGE,
}: JWTEncodeParams): Promise<string> {
  const keyMaterial = Array.isArray(secret) ? secret[0] : secret;
  const key = await hmacKey(keyMaterial);
  const now = Math.floor(Date.now() / 1000);
  const payload: JWT = { ...token, iat: now, exp: now + maxAge };
  const signingInput = `${HS256_HEADER}.${base64UrlEncode(
    new TextEncoder().encode(JSON.stringify(payload)),
  )}`;
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;
}

async function decodeSessionToken({
  token,
  secret,
}: JWTDecodeParams): Promise<JWT | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== HS256_HEADER) return null;
  const keyMaterial = Array.isArray(secret) ? secret[0] : secret;
  try {
    const key = await hmacKey(keyMaterial);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      base64UrlDecode(parts[2]),
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    );
    if (!valid) return null;
    const payload: unknown = JSON.parse(
      new TextDecoder().decode(base64UrlDecode(parts[1])),
    );
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
      return null;
    }
    const claims = payload as JWT;
    if (
      typeof claims.exp !== "number" ||
      claims.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return claims;
  } catch {
    return null;
  }
}

export const authConfig: NextAuthConfig = {
  providers: [
    Google({
      clientId: process.env.AUTH_GOOGLE_ID,
      clientSecret: process.env.AUTH_GOOGLE_SECRET,
    }),
  ],
  pages: { signIn: "/login" },
  secret: process.env.AUTH_SECRET,
  basePath: "/api/auth",
  trustHost: true,
  session: { strategy: "jwt" },
  jwt: {
    maxAge: DEFAULT_MAX_AGE,
    encode: encodeSessionToken,
    decode: decodeSessionToken,
  },
  callbacks: {
    async redirect({ url, baseUrl }) {
      let allowedOrigin = baseUrl;
      if (AUTH_URL) {
        try {
          allowedOrigin = new URL(AUTH_URL).origin;
        } catch {}
      }
      if (url.startsWith("/")) return url;
      try {
        const target = new URL(url);
        if (target.origin === allowedOrigin || target.origin === baseUrl) {
          return url;
        }
      } catch {}
      return baseUrl;
    },
  },
};
