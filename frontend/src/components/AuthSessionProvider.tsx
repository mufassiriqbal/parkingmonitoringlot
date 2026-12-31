"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";

export default function AuthSessionProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { data: session, status } = useSession();
  const pathname = usePathname();
  const redirecting = useRef(false);
  const authPage = pathname === "/login" || pathname === "/signup";

  useEffect(() => {
    if (authPage) {
      redirecting.current = false;
      return;
    }

    function returnToLogin() {
      if (redirecting.current) return;
      redirecting.current = true;
      const next = window.location.pathname + window.location.search;
      window.location.replace(`/login?${new URLSearchParams({ next })}`);
    }

    if (status === "unauthenticated") {
      returnToLogin();
      return;
    }
    if (!session) return;

    const controller = new AbortController();
    let checking = false;
    async function verifySession() {
      if (checking || redirecting.current) return;
      checking = true;
      try {
        const response = await fetch("/api/auth/session", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (response.status === 401 || (response.ok && await response.json() === null)) {
          returnToLogin();
        }
      } catch {
        // A connection failure does not establish that the session expired.
      } finally {
        checking = false;
      }
    }

    window.addEventListener("omnisight:unauthorized", verifySession);
    return () => {
      controller.abort();
      window.removeEventListener("omnisight:unauthorized", verifySession);
    };
  }, [authPage, session, status]);

  return children;
}
