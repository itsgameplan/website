import { Suspense } from "react";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { isAdmin, requireUser } from "@/lib/permissions";
import { LoginForm } from "@/components/admin/login-form";

export const metadata: Metadata = { title: "Sign in" };

/** already signed in? straight to the panel */
async function LoginGate() {
  const user = await requireUser().catch(() => null);
  if (user) redirect(isAdmin(user) ? "/admin" : "/admin/dashboard");
  return <LoginForm />;
}

export default function LoginPage() {
  return (
    <main className="ga-login">
      <div className="ga-login-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/gameplan-logo-white.png" alt="Gameplan" width={148} height={37} className="ga-login-logo" />
        <h1>Workspace sign in</h1>
        <p className="ga-muted">Projects, discussions and team updates.</p>
        <Suspense fallback={<div className="ga-login-form ga-skeleton" aria-busy="true" />}>
          <LoginGate />
        </Suspense>
      </div>
    </main>
  );
}
