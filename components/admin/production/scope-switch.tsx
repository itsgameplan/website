"use client";

import Link from "next/link";

const SCOPES = [["internal", "/admin/intelligence", "Internal", "Email, suggestions and Gameplan's own AI"], ["production", "/admin/intelligence/production", "Production", "AI in the products we built for clients"]] as const;

/** The two halves of Intelligence: how Gameplan works, and how clients' AI products are used. Their figures never mix. */
export function ScopeSwitch({ current }: { current: "internal" | "production" }) {
  return <nav className="pi-scope gx-rise" aria-label="Intelligence">
    {SCOPES.map(([id, href, name, about]) => <Link key={id} href={href} prefetch={false} className={current === id ? "is-on" : ""} aria-current={current === id ? "page" : undefined}><strong>{name}</strong><small>{about}</small></Link>)}
  </nav>;
}
