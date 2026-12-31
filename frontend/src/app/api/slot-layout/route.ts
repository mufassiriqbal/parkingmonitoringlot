import type { NextRequest } from "next/server";
import { authConfig } from "@/auth.config";
import { readEpoch } from "@/lib/epoch";
import { isSlotAdminEmail } from "@/lib/slot-admin";

const SESSION_NAMES = ["__Secure-authjs.session-token", "authjs.session-token"];
const SESSION_COOKIE = /^(?:__Secure-)?authjs\.session-token(?:\.\d+)?$/;

function mutationToken(request: NextRequest): string | undefined {
  const authorization = request.headers.get("authorization");
  if (authorization !== null) {
    return /^Bearer +([^\s]+)$/i.exec(authorization.trim())?.[1];
  }

  for (const name of SESSION_NAMES) {
    const token = request.cookies.get(name)?.value;
    if (token) return token;
    const chunks: string[] = [];
    for (let index = 0; ; index++) {
      const chunk = request.cookies.get(`${name}.${index}`)?.value;
      if (!chunk) break;
      chunks.push(chunk);
    }
    if (chunks.length) return chunks.join("");
  }
}

export async function PUT(request: NextRequest) {
  const secret = process.env.AUTH_SECRET;
  const token = mutationToken(request);
  const claims = secret && token
    ? await authConfig.jwt?.decode?.({ token, secret, salt: "" })
    : null;
  if (!claims?.epoch || claims.epoch !== readEpoch()) {
    return Response.json({ detail: "Authentication required." }, { status: 401 });
  }
  if (claims.status === "disabled" || !isSlotAdminEmail(claims.email)) {
    return Response.json({ detail: "Admin access required." }, { status: 403 });
  }

  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const scheme = request.headers.get("x-forwarded-proto") ?? request.nextUrl.protocol.slice(0, -1);
  if (origin !== null && origin !== `${scheme}://${host}`) {
    return Response.json({ detail: "Request origin is not allowed." }, { status: 403 });
  }

  const headers = new Headers();
  const sessionCookies = (request.headers.get("cookie") ?? "")
    .split(";")
    .map((cookie) => cookie.trim())
    .filter((cookie) => SESSION_COOKIE.test(cookie.split("=", 1)[0]));
  if (sessionCookies.length > 0) headers.set("cookie", sessionCookies.join("; "));
  for (const name of ["authorization", "content-type"]) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }

  try {
    const base = process.env.PARKING_BACKEND_URL || "http://127.0.0.1:8000";
    const upstream = await fetch(new URL("/api/parking/layout", base), {
      method: "PUT",
      headers,
      body: await request.text(),
      cache: "no-store",
      redirect: "error",
    });
    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("content-type") ?? "application/json",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return Response.json({ detail: "Could not reach the parking backend." }, { status: 502 });
  }
}
