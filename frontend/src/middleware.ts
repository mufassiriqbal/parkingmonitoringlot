import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "@/auth.config";

export default NextAuth(authConfig).auth((req) => {
  if (!req.auth) {
    if (req.nextUrl.pathname === "/api/me") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const proto = req.headers.get("x-forwarded-proto") ?? "http";
    const host =
      req.headers.get("x-forwarded-host") ??
      req.headers.get("host") ??
      req.nextUrl.host;
    return NextResponse.redirect(new URL("/login", `${proto}://${host}`));
  }
  return NextResponse.next();
});

export const config = {
  matcher: ["/((?!login|signup|api/auth|_next|favicon).*)"],
};
