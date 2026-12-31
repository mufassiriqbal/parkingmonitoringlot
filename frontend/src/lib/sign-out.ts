"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { signOut } from "@/auth";
import { secureAuthCookies } from "@/lib/auth-navigation";

export async function endSession() {
  try {
    await signOut({ redirect: false, redirectTo: "/login" });
  } finally {
    const jar = await cookies();
    const secure = secureAuthCookies(await headers());
    for (const { name } of jar.getAll()) {
      if (/^(?:(?:__Host-|__Secure-))?authjs\.(?:session-token(?:\.\d+)?|callback-url|csrf-token|pkce\.code_verifier|state|nonce)$/.test(name)) {
        // Browsers enforce cookie prefix rules even when expiring a cookie.
        jar.set(name, "", {
          path: "/",
          httpOnly: true,
          sameSite: "lax",
          secure: secure || name.startsWith("__Secure-") || name.startsWith("__Host-"),
          maxAge: 0,
          expires: new Date(0),
        });
      }
    }
  }
  redirect("/login");
}
