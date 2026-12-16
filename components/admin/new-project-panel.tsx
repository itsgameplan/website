"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AppUser } from "@/lib/permissions";
import { majorToMinor } from "@/lib/money-input";
import { ClassificationFields, type ClassificationValue } from "@/components/admin/ai/classification-fields";
import { rise } from "@/components/admin/motion";
import { ProjectIconPicker } from "@/components/admin/project-icon";
import { DemoPicker, type DemoChoice } from "@/components/admin/project-demos";
import type { Folders } from "@/components/admin/project-folders";
import { ErrorLine, Head, api, canCreate, canFinance, json, useLoad } from "@/components/admin/workspace-shared";

type FieldErrors = Partial<Record<"title" | "clientName" | "dueDate" | "stagingUrl" | "productionUrl" | "newFolderName" | "contractValueMinor" | "currency" | "aiComplexity", string>>;
const START_STATUSES = [["PLANNED", "Planned"], ["ACTIVE", "Active"], ["ON_HOLD", "On hold"]] as const;
const validUrl = (value: string) => { try { const u = new URL(value); return u.protocol === "http:" || u.protocol === "https:"; } catch { return false; } };

/** A labelled field with its validation message tied to the input. */
function Field({ label, name, error, children }: { label: string; name: string; error?: string; children: ReactNode }) {
  return <label>{label}{children}{error && <span id={`np-${name}-error`} className="ga-error gp-field-error" role="alert">{error}</span>}</label>;
}
function Section({ title, hint, index, children }: { title: string; hint?: string; index: number; children: ReactNode }) {
  return <section className="gx-rise" style={rise(index)}><h2>{title}</h2>{hint && <p className="ga-muted ga-small">{hint}</p>}{children}</section>;
}
const a11y = (name: string, error?: string) => ({ name, "aria-invalid": error ? true : undefined, "aria-describedby": error ? `np-${name}-error` : undefined }) as const;

/** What the form says is wrong before anything is sent (the server checks again). */
export function validateNewProject(values: Record<string, string>, finance: boolean, newFolder: boolean): FieldErrors {
  const errors: FieldErrors = {};
  if (!values.title?.trim()) errors.title = "Enter a title.";
  if (!values.clientName?.trim()) errors.clientName = "Enter the client's name.";
  if (values.startDate && values.dueDate && values.dueDate < values.startDate) errors.dueDate = "The due date can't be before the start date.";
  for (const key of ["stagingUrl", "productionUrl"] as const) if (values[key]?.trim() && !validUrl(values[key].trim())) errors[key] = "Use a full address starting with http:// or https://.";
  if (values.usesAi === "yes" && !values.aiComplexity) errors.aiComplexity = "Choose how complex the AI is.";
  if (newFolder && !values.newFolderName?.trim()) errors.newFolderName = "Name the new folder.";
  if (finance && values.contractValueMinor?.trim()) {
    try { majorToMinor(values.contractValueMinor); } catch (cause) { errors.contractValueMinor = (cause as Error).message; }
    if (!/^[A-Z]{3}$/.test(values.currency || "EGP")) errors.currency = "Use a 3-letter currency code, such as EGP.";
  }
  return errors;
}

export function NewProjectPanel({ user }: { user: AppUser }) {
  const [error, setError] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [memberIds, setMemberIds] = useState<string[]>([]);
  // once the project exists the form is done: a second submit must never create a second project
  const [created, setCreated] = useState<{ id: number; financeError: string } | null>(null);
  const submitting = useRef(false);
  const router = useRouter();
  const { data } = useLoad<{ members: { id: string; name: string; email: string }[] }>("/api/admin/staff");
  const folders = useLoad<Folders>("/api/admin/folders");
  // "" = no folder, "new" = create one with the typed name, otherwise an existing folder id (?folder= preselects it)
  const [folderChoice, setFolderChoice] = useState("");
  useEffect(() => { const f = new URLSearchParams(window.location.search).get("folder"); if (f && /^[1-9]\d*$/.test(f)) queueMicrotask(() => setFolderChoice(f)); }, []);
  // only admins see the Demos page, so only they can link demos
  const admin = user.role === "OWNER" || user.role === "ADMIN";
  const [demoLinks, setDemoLinks] = useState<DemoChoice[]>([]);
  const [ai, setAi] = useState<ClassificationValue>({ usesAi: "", complexity: "" });
  const finance = canFinance(user);

  async function saveContract(id: number, values: Record<string, string>) {
    await api(`/api/admin/projects/${id}/finance`, json("PATCH", { valueMinor: majorToMinor(values.contractValueMinor), currency: values.currency || "EGP", collectedMinor: "0" }));
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting.current || created) return;
    const values = Object.fromEntries([...new FormData(e.currentTarget).entries()].map(([k, v]) => [k, String(v)]));
    const found = validateNewProject(values, finance, folderChoice === "new");
    setErrors(found);
    if (Object.keys(found).length) { setError("Fix the highlighted fields and try again."); return; }
    submitting.current = true; setBusy(true); setError("");
    try {
      let folderId: string | number | null = folderChoice && folderChoice !== "new" ? folderChoice : null;
      if (folderChoice === "new") {
        const name = values.newFolderName.trim();
        const existing = folders.data?.folders.find((f) => f.name.toLowerCase() === name.toLowerCase());
        folderId = existing ? existing.id : (await api<{ id: number }>("/api/admin/folders", json("POST", { name }))).id;
        setFolderChoice(String(folderId)); folders.reload();
      }
      const { newFolderName: _name, contractValueMinor: _value, currency: _currency, ...fields } = values; void _name; void _value; void _currency;
      const result = await api<{ id: number }>("/api/admin/projects", json("POST", { ...fields, memberIds, folderId, demoLinks: demoLinks.map(({ kind, id }) => ({ kind, id })) }));
      let financeError = "";
      if (finance && values.contractValueMinor?.trim()) { try { await saveContract(result.id, values); } catch (cause) { financeError = (cause as Error).message; } }
      if (!financeError) { router.push(`/admin/projects/${result.id}`); return; }
      setCreated({ id: result.id, financeError });
    } catch (err) { setError((err as Error).message); submitting.current = false; }
    finally { setBusy(false); }
  }

  if (!canCreate(user)) return <p role="alert">Project creation is not available for this role.</p>;
  if (created) return <>
    <Head title="Project created" />
    <section className="gp-section gx-glass" role="status">
      <p>The project was created, but its contract value was not saved: {created.financeError}</p>
      <p className="ga-muted">You can enter it on the project&apos;s Financials tab.</p>
      <Link className="ga-btn ga-btn-primary" href={`/admin/projects/${created.id}?tab=financials`}>Open the project</Link>
    </section>
  </>;
  return <>
    <Head title="New project" />
    <form className="gp-form" onSubmit={submit} noValidate>
      <Section title="Basic information" index={1}>
        <Field label="Title" name="title" error={errors.title}><input {...a11y("title", errors.title)} required maxLength={160} autoFocus /></Field>
        <Field label="Client" name="clientName" error={errors.clientName}><input {...a11y("clientName", errors.clientName)} required maxLength={160} /></Field>
        <Field label="Description" name="description"><textarea name="description" rows={3} maxLength={5000} /></Field>
        <Field label="Status" name="status"><select name="status" defaultValue="PLANNED">{START_STATUSES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
        <Field label="Folder" name="folderChoice"><select name="folderChoice" value={folderChoice} onChange={(e) => setFolderChoice(e.target.value)}><option value="">No folder</option>{folders.data?.folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}<option value="new">+ New folder…</option></select></Field>
        {folderChoice === "new" && <Field label="New folder name" name="newFolderName" error={errors.newFolderName}><input {...a11y("newFolderName", errors.newFolderName)} maxLength={80} placeholder="e.g. Client demos" /></Field>}
        <ProjectIconPicker />
      </Section>
      <Section title="Team and schedule" index={2}>
        <label>Team members<select aria-label="Add team member" value="" onChange={(e) => { if (e.target.value) setMemberIds([...new Set([...memberIds, e.target.value])]); }}><option value="">Select a member</option>{data?.members?.filter((m) => !memberIds.includes(m.id)).map((m) => <option value={m.id} key={m.id}>{m.name}</option>)}</select></label>
        {memberIds.length > 0 && <div className="gp-chips">{memberIds.map((id) => { const name = data?.members?.find((m) => m.id === id)?.name || id; return <button type="button" className="gp-pill" key={id} aria-label={`Remove ${name}`} onClick={() => setMemberIds(memberIds.filter((m) => m !== id))}>{name} ×</button>; })}</div>}
        <div className="gp-form-pair">
          <Field label="Start date" name="startDate"><input name="startDate" type="date" /></Field>
          <Field label="Due date" name="dueDate" error={errors.dueDate}><input {...a11y("dueDate", errors.dueDate)} type="date" /></Field>
        </div>
      </Section>
      <Section title="AI" hint="Whether the product itself uses AI. You can change this later on the project's AI tab." index={3}>
        <ClassificationFields value={ai} error={errors.aiComplexity} allowOpen onChange={setAi} />
      </Section>
      <Section title="Environments" hint="Optional." index={3}>
        <Field label="Staging URL" name="stagingUrl" error={errors.stagingUrl}><input {...a11y("stagingUrl", errors.stagingUrl)} type="url" placeholder="https://staging.example.com" /></Field>
        <Field label="Production URL" name="productionUrl" error={errors.productionUrl}><input {...a11y("productionUrl", errors.productionUrl)} type="url" placeholder="https://example.com" /></Field>
      </Section>
      {admin && <Section title="Demos" hint="Optional. Link demos or a whole demo folder; they show on the project's Demos tab." index={4}>
        <DemoPicker value={demoLinks} busy={busy} onAdd={(c) => setDemoLinks((l) => [...l, c])} onRemove={(c) => setDemoLinks((l) => l.filter((x) => x.kind !== c.kind || x.id !== c.id))} />
      </Section>}
      {finance && <Section title="Finance" hint="Optional. Whole currency units, for example 80000.00." index={4}>
        <div className="gp-form-pair">
          <Field label="Contract value" name="contractValueMinor" error={errors.contractValueMinor}><input {...a11y("contractValueMinor", errors.contractValueMinor)} type="text" inputMode="decimal" placeholder="80000.00" /></Field>
          <Field label="Currency" name="currency" error={errors.currency}><input {...a11y("currency", errors.currency)} defaultValue="EGP" maxLength={3} /></Field>
        </div>
      </Section>}
      <div aria-live="polite"><ErrorLine message={error} /></div>
      <div className="gp-form-actions"><Link href="/admin/projects" className="ga-btn ga-btn-ghost">Cancel</Link><button className="ga-btn ga-btn-primary gx-glow" disabled={busy}>{busy ? "Creating…" : "Create project"}</button></div>
    </form>
  </>;
}
