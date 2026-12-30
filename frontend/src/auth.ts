import NextAuth, { CredentialsSignin, type DefaultSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import type { JWT } from "next-auth/jwt";
import { authConfig } from "@/auth.config";
import {
  getUsersCollection,
  type UserDocument,
  type UserRole,
  type UserStatus,
} from "@/lib/mongo";
import { verifyPassword } from "@/lib/users";

declare module "next-auth" {
  interface Session {
    user: {
      role: UserRole;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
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

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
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
    async signIn({ user, account }) {
      const email = (user.email ?? "").trim().toLowerCase();
      if (!email) return false;
      try {
        const users = await getUsersCollection();
        const now = new Date();
        const update: Partial<UserDocument> = {
          name: user.name ?? null,
          lastLoginAt: now,
        };
        if (account?.provider !== "credentials") {
          update.image = user.image ?? null;
        }
        const role: UserRole = ADMIN_EMAILS.has(email) ? "admin" : "viewer";
        await users.updateOne(
          { email },
          {
            $set: update,
            $setOnInsert: {
              email,
              role,
              status: "active",
              createdAt: now,
            },
          },
          { upsert: true },
        );
        return true;
      } catch {
        return false;
      }
    },
    async jwt({ token, user, trigger }) {
      const email = (user?.email ?? token.email ?? "").trim().toLowerCase();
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
          token.role = doc?.role === "admin" ? "admin" : "viewer";
          token.status = doc?.status === "disabled" ? "disabled" : "active";
          token.roleCheckedAt = now;
        } catch {
          if (!token.role) token.role = "viewer";
          if (!token.status) token.status = "active";
        }
      }
      return token;
    },
    async session({ session, token }) {
      session.user.role = token.role === "admin" ? "admin" : "viewer";
      return session;
    },
  },
});
