"use client";

import { useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Languages, Mail } from "lucide-react";
import { ThemePicker } from "@/components/admin/theme-picker";
import { leavePage, PageArrived } from "@/components/client-portal/portal-motion";
import { clientPortal } from "@/i18n/client-portal";
import type { Locale } from "@/i18n/translations";
import { WELCOME_KEY } from "@/lib/portal-look";
import { CONTACT_EMAIL } from "@/lib/site-links";

type Reply = { ok: true } | { ok: false; reason: "invalid" | "expired" | "limited" | "error" } | { ok: false; reason: "not-yet"; startsAt: string };

/** Portal sign-in, for clients with a project and for guests of a demo or a demo folder. */
export function PortalLogin({ locale }: { locale: Locale }) {
  const c = clientPortal[locale], other = locale === "ar" ? "en" : "ar";
  const [Back, Forward] = locale === "ar" ? [ArrowRight, ArrowLeft] : [ArrowLeft, ArrowRight];
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [state, setState] = useState<"idle" | "checking" | "in">("idle");
  const [message, setMessage] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setState("checking"); setMessage("");
    let reply: Reply;
    try {
      const res = await fetch("/api/client/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
      reply = (await res.json()) as Reply;
    } catch { reply = { ok: false, reason: "error" }; }
    if (reply.ok) {
      setState("in");
      try { sessionStorage.setItem(WELCOME_KEY, "1"); } catch { /* no welcome then */ }
      // a full page load: the welcome is drawn before anything else, and nothing from before the sign-in is reused
      leavePage(() => window.location.assign(`/${locale}/client/dashboard`));
      return;
    }
    setMessage(reply.reason === "not-yet" ? c.notYet(new Intl.DateTimeFormat(locale === "ar" ? "ar" : "en-GB", { dateStyle: "long", timeStyle: "short" }).format(new Date(reply.startsAt))) : c[reply.reason] ?? c.error);
    setState("idle");
  };

  return (
    <main className="cp-login cp-main">
      <PageArrived />
      <header className="cp-login-top">
        <a href={`/${locale}`} className="ga-btn ga-btn-ghost"><Back size={15} aria-hidden="true" />{c.toSite}</a>
        <span className="cp-login-tools">
          <ThemePicker labels={c.look} />
          <a className="gx-icon-round" href={`/${other}/client`} hrefLang={other} lang={other} aria-label={c.language} title={c.language}><Languages size={18} aria-hidden="true" /></a>
        </span>
      </header>
      <section className="ga-login-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/gameplan-logo-white.png" alt="Gameplan" className="ga-login-logo" />
        <span className="gx-eyebrow">{c.tag}</span>
        <h1>{c.title} <span className="gx-grad">{c.accent}</span></h1>
        <p className="ga-muted">{c.intro}</p>
        <form className="ga-login-form" onSubmit={submit} aria-label={c.signInTitle} aria-busy={state !== "idle"}>
          <label>{c.email}<input type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required /></label>
          <label>{c.password}<input type="password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></label>
          <button type="submit" className="ga-btn ga-btn-primary" disabled={state !== "idle"}>{state === "in" ? c.redirecting : state === "checking" ? c.checking : c.submit}<Forward size={16} aria-hidden="true" /></button>
          <div aria-live="polite">{message && <p className="ga-error">{message}</p>}</div>
        </form>
        <p className="ga-muted ga-small cp-login-help">{c.help} <a href={`mailto:${CONTACT_EMAIL}`} dir="ltr"><Mail size={13} aria-hidden="true" />{CONTACT_EMAIL}</a></p>
      </section>
    </main>
  );
}
