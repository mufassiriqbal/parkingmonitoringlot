export function localAuthPath(value: unknown, fallback = "/"): string {
  if (typeof value !== "string" || !value.startsWith("/")) return fallback;
  try {
    const path = decodeURIComponent(value.split(/[?#]/, 1)[0]);
    if (path.startsWith("//") || /[\\\x00-\x20\x7f]/.test(path)) return fallback;
    const parsed = new URL(value, "https://local.invalid");
    if (parsed.origin !== "https://local.invalid" || parsed.pathname.startsWith("//")) return fallback;
    return parsed.pathname + parsed.search + parsed.hash;
  } catch {
    return fallback;
  }
}

export function secureAuthCookies(headers?: Pick<Headers, "get">, protocol?: string) {
  const configured = process.env.AUTH_URL ?? process.env.NEXTAUTH_URL;
  const forwarded = headers?.get("x-forwarded-proto")?.split(",")[0].trim().toLowerCase();
  return forwarded === "https" || protocol === "https:" || configured?.startsWith("https://") === true;
}
