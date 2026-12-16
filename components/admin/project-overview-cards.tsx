"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ErrorLine, money, statusLabel, useLoad, type Detail } from "@/components/admin/workspace-shared";
import type { ContractState } from "@/lib/project-lifecycle";
import { formatDate, humanize } from "@/lib/format";

/** Read-only pieces of the project page: one fact, the activity list and the finance summary. */

export function Fact({ label, children }: { label: string; children: ReactNode }) { return <div><dt>{label}</dt><dd>{children}</dd></div>; }

/** A link to another tab of this project: switches in place, and still opens in a new browser tab. */
export function TabLink({ id, tab, onOpen, children }: { id: string; tab: string; onOpen: () => void; children: ReactNode }) {
  return <Link className="gx-link" href={`/admin/projects/${id}?tab=${tab}`} prefetch={false} onNavigate={(e) => { e.preventDefault(); onOpen(); }}>{children}</Link>;
}

type Activity = Detail["activity"][number];
const metaOf = (a: Activity) => (a.metadata && typeof a.metadata === "object" ? a.metadata : {}) as { client?: unknown; automatic?: unknown; from?: unknown; to?: unknown };

const ACTION_TEXT: Record<string, string> = { "task.evidence_added": "Message linked to a task", "automation.updated": "AI settings for messages changed", "enquiry.added": "Website message filed here",
  "ai.classified": "AI use of the product recorded", "ai.settings_changed": "AI monitoring settings changed", "ai.deployment_added": "Application added to AI monitoring", "ai.deployment_updated": "Monitored application changed", "ai.monitoring_changed": "AI monitoring turned on, paused or ended",
  "ai.key_created": "Monitoring key created", "ai.key_rotated": "Monitoring key replaced", "ai.key_revoked": "Monitoring key revoked", "ai.invoice_recorded": "AI provider invoice recorded" };

/** An activity entry in words; a status change says where it came from and went to. */
function activityText(a: Activity) {
  if (ACTION_TEXT[a.action]) return ACTION_TEXT[a.action];
  const { from, to } = metaOf(a);
  if (typeof from !== "string" || typeof to !== "string") return humanize(a.action);
  const change = `changed from ${statusLabel(from)} to ${statusLabel(to)}`;
  if (a.action === "project.completed") return `Project completed (was ${statusLabel(from)})`;
  if (a.action === "project.status_changed") return `Status ${change}`;
  if (a.action === "project.service_changed") return `Ongoing service ${change}`;
  return `${humanize(a.action)}: ${statusLabel(from)} to ${statusLabel(to)}`;
}
/** Client-portal activity has no staff actor: it carries the client's name instead. */
const actorOf = (a: Activity) => { const { client, automatic } = metaOf(a); return a.actor_name || (automatic === true ? "GamePlan AI" : typeof client === "string" ? `${client} (client)` : "Former member"); };

export function ActivityList({ items }: { items: Activity[] }) {
  if (!items.length) return <p className="gx-empty-line">No activity yet.</p>;
  return <ol className="gx-timeline">{items.map((a) => <li key={a.id}><div><strong>{activityText(a)}</strong><small>{actorOf(a)} · {formatDate(a.created_at)}</small></div></li>)}</ol>;
}

type FinanceSummaryData = { contract: { currency: string } | null; contract_state: ContractState; totals: { contract: string; collected: string; remaining: string; overdue: string; mrr: string } };
const CONTRACT_LABELS: Record<ContractState, string> = { MISSING: "No contract recorded", UNSIGNED: "No signing date", NO_DOCUMENT: "Signed, document missing", SIGNED: "Signed" };

/** Rendered only for people with finance access, so nobody else's browser asks for the figures. */
export function FinanceSummary({ id, onOpen }: { id: string; onOpen: () => void }) {
  const { data, error } = useLoad<FinanceSummaryData>(`/api/admin/projects/${id}/finance`);
  const currency = data?.contract?.currency ?? "EGP";
  const tone = data?.contract_state === "SIGNED" ? "ok" : data?.contract_state === "MISSING" ? "bad" : "warn";
  return <section className="gp-section gx-glass" aria-labelledby="gp-finance">
    <header className="gp-section-head"><h2 id="gp-finance">Contract and finance</h2><TabLink id={id} tab="financials" onOpen={onOpen}>Open financials</TabLink></header>
    <ErrorLine message={error} />
    {!data && !error && <p className="ga-muted">Loading…</p>}
    {data && <dl className="gp-facts">
      <Fact label="Contract"><span className={`gx-due gx-due-${tone}`}>{CONTRACT_LABELS[data.contract_state]}</span></Fact>
      {data.contract_state !== "MISSING" && <>
        <Fact label="Value">{money(data.totals.contract, currency)}</Fact>
        <Fact label="Collected">{money(data.totals.collected, currency)}</Fact>
        <Fact label="Remaining">{money(data.totals.remaining, currency)}</Fact>
        <Fact label="Overdue"><span className={BigInt(data.totals.overdue) > BigInt(0) ? "gx-neg" : undefined}>{money(data.totals.overdue, currency)}</span></Fact>
        <Fact label="Monthly">{money(data.totals.mrr, currency)}</Fact>
      </>}
    </dl>}
  </section>;
}
