"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Session } from "next-auth";
import { signOut } from "next-auth/react";

const links = [
  { href: "/", label: "Overview" },
  { href: "/reports", label: "Reports" },
  { href: "/chat", label: "Chat" },
];

export default function TopNav({ session }: { session: Session | null }) {
  const pathname = usePathname();

  return (
    <nav className="nav" aria-label="Primary navigation">
      <div className="nav-inner">
        <div className="nav-identity">
          <span className="nav-mark" aria-hidden="true" />
          <Link className="nav-brand" href="/">
            OmniSight
          </Link>
          <span className="nav-device">Edge · Jetson</span>
        </div>
        <div className="nav-links">
          {links.map((link) => {
            const active = pathname === link.href;
            return (
              <Link
                aria-current={active ? "page" : undefined}
                className={`nav-link${active ? " is-active" : ""}`}
                href={link.href}
                key={link.href}
              >
                {link.label}
              </Link>
            );
          })}
        </div>
        <div className="nav-balance">
          {session?.user && (
            <div
              className="nav-account"
              style={{ display: "flex", alignItems: "center", gap: "0.625rem" }}
            >
              <span className="status-pill">
                <span>{session.user.email}</span>
                <span
                  className="nav-account-role"
                  style={{
                    color:
                      session.user.role === "admin"
                        ? "var(--warning)"
                        : "var(--cyan)",
                    fontFamily: "var(--font-mono)",
                    fontSize: "0.6875rem",
                    textTransform: "uppercase",
                  }}
                >
                  {session.user.role}
                </span>
              </span>
              <button
                className="button-secondary"
                type="button"
                onClick={() => void signOut({ callbackUrl: "/login" })}
              >
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </nav>
  );
}
