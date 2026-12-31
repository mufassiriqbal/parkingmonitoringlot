"use client";

import Link from "next/link";
import { Inter } from "next/font/google";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { useEffect, useRef, useState } from "react";
import type { Session } from "next-auth";
import { endSession } from "@/lib/sign-out";
import "./top-nav.css";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-inter",
  display: "swap",
});

const links = [
  { href: "/", label: "Overview" },
  { href: "/reports", label: "Reports" },
  { href: "/chat", label: "Chat" },
];

export default function TopNav({ session }: { session: Session | null }) {
  const pathname = usePathname();
  const { data, status } = useSession();
  const [open, setOpen] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const user = status === "authenticated" && data?.user?.email === session?.user?.email
    ? data.user
    : null;

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: Event) {
      if (event.target instanceof Node && !nav.current?.contains(event.target)) setOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        toggle.current?.focus();
      }
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  if (pathname === "/login" || pathname === "/signin" || pathname === "/signup") return null;

  return (
    <nav className={`nav nav-command ${inter.variable}`} aria-label="Primary navigation" ref={nav}>
      <div className="nav-inner">
        <button
          ref={toggle}
          type="button"
          className="nav-toggle"
          aria-controls="primary-links"
          aria-expanded={open}
          aria-label={open ? "Close navigation" : "Open navigation"}
          onClick={() => setOpen(!open)}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path
              d={open ? "M5 5L19 19M19 5L5 19" : "M3 6H21M3 12H21M3 18H21"}
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        </button>
        <div className="nav-identity">
          <span className="nav-mark" aria-hidden="true" />
          <Link className="nav-brand" href="/" onClick={() => setOpen(false)}>
            OmniSight
          </Link>
          <span className="nav-device">EDGE · JETSON</span>
        </div>
        <div className="nav-links" id="primary-links" data-open={open}>
          {links.map((link) => {
            const active = pathname === link.href || (link.href === "/chat" && pathname === "/c");
            return (
              <Link
                aria-current={active ? "page" : undefined}
                className={`nav-link${active ? " is-active" : ""}`}
                href={link.href}
                key={link.href}
                onClick={() => setOpen(false)}
              >
                {link.label}
              </Link>
            );
          })}
        </div>
        {user?.email && (
          <div className="nav-balance">
            <div className="nav-account">
              <span className="status-pill nav-account-chip">
                <span className="nav-live"><span className="nav-live-dot" aria-hidden="true" />Live</span>
                <span className="nav-email" title={user.email}>{user.email}</span>
                {user.role === "admin" && <span className="nav-account-role">ADMIN</span>}
              </span>
              <form action={endSession}>
                <button className="button-secondary" type="submit">
                  Sign out
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    </nav>
  );
}
