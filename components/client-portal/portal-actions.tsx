"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";

/** Ends the client session and returns to the sign-in page. */
export function SignOutButton({ locale, label }: { locale: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className="gp-portal-signout gp-mono" disabled={busy}
      onClick={async () => { setBusy(true); await fetch("/api/client/logout", { method: "POST" }).catch(() => {}); router.replace(`/${locale}/client`); router.refresh(); }}>
      <LogOut size={14} aria-hidden="true" />{label}
    </button>
  );
}
