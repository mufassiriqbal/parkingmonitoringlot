import NextAuth, { AuthError, CredentialsSignin, type DefaultSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { authConfig } from "@/auth.config";
import { readEpoch } from "@/lib/epoch";
import {
  getUsersCollection,
  type UserDocument,
  type UserRole,
  type UserStatus,
} from "@/lib/mongo";
import { normalizeEmail, verifyPassword } from "@/lib/users";
import { localAuthPath, secureAuthCookies } from "@/lib/auth-navigation";

declare module "next-auth" {
  interface Session {
    user: {
      role: UserRole;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    epoch?: string | null;
    role?: UserRole;
    status?: UserStatus;
    roleCheckedAt?: number;
  }
}

class RateLimitedSignIn extends CredentialsSignin {
  constructor() {
    super("Rate limited");
    this.code = "locked";
  }
}

const ADMIN_EMAILS = new Set(
  (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean),
);
const ROLE_REFRESH_MS = 15 * 60 * 1000;

export const { handlers, auth, signIn, signOut } = NextAuth(async (request) => ({
  ...authConfig,
  useSecureCookies: secureAuthCookies(request?.headers ?? await headers(), request?.nextUrl.protocol),
  providers: [
    ...authConfig.providers,
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const email =
          typeof credentials?.email === "string" ? credentials.email : "";
        const password =
          typeof credentials?.password === "string" ? credentials.password : "";
        if (!email || !password) throw new CredentialsSignin();
        const result = await verifyPassword(email, password);
        if (!result.ok) {
          if (result.reason === "unavailable") throw new AuthError("Sign-in service unavailable");
          if (result.reason === "locked") throw new RateLimitedSignIn();
          throw new CredentialsSignin();
        }
        return {
          id: result.user.email,
          email: result.user.email,
          name: result.user.name,
        };
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
    authorized({ auth: session, request }) {
      const { pathname, search, searchParams } = request.nextUrl;
      const authPage = pathname === "/login" || pathname === "/signup";
      const signedIn = Boolean(session?.user?.email);
      if (authPage && (!signedIn || request.method !== "GET")) return true;
      if (!authPage && signedIn) return true;
      if (pathname.startsWith("/api/")) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }

      const host = request.headers.get("x-forwarded-host")?.split(",")[0].trim()
        || request.headers.get("host") || request.nextUrl.host;
      const secure = secureAuthCookies(request.headers, request.nextUrl.protocol);
      const target = new URL(`${secure ? "https" : "http"}://${host}/`);
      if (authPage) {
        const next = localAuthPath(searchParams.get("next") ?? searchParams.get("callbackUrl"));
        const destination = new URL(next, target);
        return NextResponse.redirect(
          /^\/(login|signup)(\/|$)/.test(destination.pathname) ? new URL("/", target) : destination,
        );
      }
      target.pathname = "/login";
      target.searchParams.set("next", pathname + search);
      return NextResponse.redirect(target);
    },
    async signIn({ user, account, profile }) {
      const email = normalizeEmail(user.email ?? "");
      if (!email) return false;
      try {
        const users = await getUsersCollection();
        const now = new Date();
        const update: Partial<UserDocument> = {
          name: user.name ?? null,
          lastLoginAt: now,
        };
        if (account?.provider === "credentials") {
          const result = await users.updateOne({ email, status: { $ne: "disabled" } }, { $set: update });
          return result.matchedCount === 1;
        }
        if (account?.provider !== "google" || profile?.email_verified !== true) return false;
        update.image = user.image ?? null;
        const role: UserRole = ADMIN_EMAILS.has(email) ? "admin" : "viewer";
        await users.updateOne(
          { email, passwordHash: null, status: { $ne: "disabled" } },
          {
            $set: update,
            $setOnInsert: {
              email,
              role,
              provider: "google",
              status: "active",
              createdAt: now,
            },
          },
          { upsert: true },
        );
        return true;
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === 11000) {
          return false;
        }
        console.error("[auth] Account storage unavailable during sign-in.");
        return "/login?error=unavailable";
      }
    },
    async jwt({ token, user, trigger }) {
      const epoch = readEpoch();
      if (user) token.epoch = epoch;
      if (!epoch || token.epoch !== epoch) return null;
      const email = normalizeEmail(user?.email ?? token.email ?? "");
      if (!email || token.status === "disabled") return null;
      const now = Date.now();
      const needsRefresh =
        Boolean(user) ||
        trigger === "signIn" ||
        !token.roleCheckedAt ||
        now - token.roleCheckedAt >= ROLE_REFRESH_MS;
      if (needsRefresh) {
        try {
          const users = await getUsersCollection();
          const doc = await users.findOne(
            { email },
            { projection: { role: 1, status: 1 } },
          );
          if (!doc || doc.status === "disabled") return null;
          token.role = doc.role === "admin" ? "admin" : "viewer";
          token.status = "active";
          token.roleCheckedAt = now;
        } catch {
          if (!token.role) token.role = "viewer";
          if (!token.status) token.status = "active";
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (!token.epoch || token.epoch !== readEpoch()) {
        throw new Error("Session expired");
      }
      session.user.role = token.role === "admin" ? "admin" : "viewer";
      return session;
    },
  },
}));
