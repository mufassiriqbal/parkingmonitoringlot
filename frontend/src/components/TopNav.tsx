"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/", label: "Overview" },
  { href: "/reports", label: "Reports" },
  { href: "/chat", label: "Chat" },
];

export default function TopNav() {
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
        <span className="nav-balance" aria-hidden="true" />
      </div>
    </nav>
  );
}
