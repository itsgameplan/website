"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, ArrowUpRight, KeyRound, Mail } from "lucide-react";
import { Reveal } from "@/components/ui/reveal";
import { PageShell } from "@/components/page-shell";
import { clientPortal } from "@/i18n/client-portal";
import type { Dictionary, Locale } from "@/i18n/translations";
import type { GuestDemo } from "@/lib/demos";
import { CONTACT_EMAIL } from "@/lib/site-links";

type Reply =
  | { ok: true; kind: "client" }
  | { ok: true; kind: "demo"; demos: GuestDemo[] }
  | { ok: false; reason: "invalid" | "expired" | "limited" | "error" }
  | { ok: false; reason: "not-yet"; startsAt: string };

/**
 * Client portal sign-in. A client account opens their dashboard; a demo-only guest login still goes
 * straight to the demo (or a choice of demos), as the old Access Demo page did.
 */
export function ClientLoginPage({ locale, t, notice }: { locale: Locale; t: Dictionary; notice?: string }) {
  const c = clientPortal[locale];
  const router = useRouter();
  const Forward = locale === "ar" ? ArrowLeft : ArrowRight;
  const fmt = (iso: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar" : "en-GB", { dateStyle: "long", timeStyle: "short" }).format(new Date(iso));

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(notice ?? "");
  const [choices, setChoices] = useState<GuestDemo[] | null>(null);
  const [redirecting, setRedirecting] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    let reply: Reply;
    try {
      const res = await fetch("/api/client/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
      reply = (await res.json().catch(() => ({ ok: false, reason: "error" }))) as Reply;
    } catch {
      reply = { ok: false, reason: "error" };
    }
    if (reply.ok && reply.kind === "client") {
      setRedirecting(true);
      router.push(`/${locale}/client/dashboard`);
      return;
    }
    if (reply.ok) {
      if (reply.demos.length === 1) {
        setRedirecting(true);
        window.location.assign(reply.demos[0].url);
        return;
      }
      setChoices(reply.demos);
    } else {
      setMessage(reply.reason === "not-yet" ? c.notYet(fmt(reply.startsAt)) : c[reply.reason] ?? c.error);
    }
    setBusy(false);
  };

  const reset = () => { setChoices(null); setPassword(""); setMessage(""); };

  return (
    <PageShell locale={locale} t={t} page="client">
      <section className="gp-page-hero gp-demo-hero">
        <div className="gp-page-inner gp-demo-inner">
          <div>
            <Reveal><span className="gp-page-tag gp-mono">{c.tag}</span></Reveal>
            <Reveal delay={80}><h1 className="gp-display gp-page-title">{c.title} <em>{c.accent}</em></h1></Reveal>
            <Reveal delay={140}><p className="gp-page-intro">{c.intro}</p></Reveal>
            <Reveal delay={200}>
              <p className="gp-demo-help">{c.help} <a href={`mailto:${CONTACT_EMAIL}`} dir="ltr"><Mail size={15} />{CONTACT_EMAIL}</a></p>
            </Reveal>
          </div>

          <Reveal delay={160}>
            {choices ? (
              <div className="gp-demo-card">
                <p className="gp-demo-lead">{c.choose}</p>
                <ul className="gp-demo-choices">
                  {choices.map((d) => (
                    <li key={d.url + d.title}>
                      <a href={d.url} className="gp-demo-choice">
                        {d.imageUrl
                          // eslint-disable-next-line @next/next/no-img-element
                          ? <img src={d.imageUrl} alt="" />
                          : <span className="gp-demo-choice-ph" aria-hidden="true"><KeyRound size={20} /></span>}
                        <span>
                          <strong>{d.title}</strong>
                          {d.description && <span className="gp-demo-desc">{d.description}</span>}
                          <span className="gp-demo-until gp-mono">{c.until(fmt(d.endsAt))}</span>
                        </span>
                        <ArrowUpRight size={18} aria-hidden="true" />
                      </a>
                    </li>
                  ))}
                </ul>
                <button type="button" className="gp-demo-other gp-mono" onClick={reset}>{c.other}</button>
              </div>
            ) : (
              <form className="gp-demo-card gp-demo-form" onSubmit={submit} aria-busy={busy}>
                <span className="gp-brief-step gp-mono"><KeyRound size={12} aria-hidden="true" /> {c.nav}</span>
                <label>
                  <span>{c.email}</span>
                  <input type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required />
                </label>
                <label>
                  <span>{c.password}</span>
                  <input type="password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
                </label>
                <button type="submit" className="gp-primary gp-demo-submit" disabled={busy || redirecting}>
                  {redirecting ? c.redirecting : busy ? c.checking : c.submit}<Forward size={18} />
                </button>
                <div aria-live="polite">{message && <p className="gp-demo-msg">{message}</p>}</div>
              </form>
            )}
          </Reveal>
        </div>
      </section>
    </PageShell>
  );
}
