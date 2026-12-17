"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Check, UserPen } from "lucide-react";

export type NameLabels = { title: string; name: string; save: string; saving: string; saved: string; failed: string; cancel: string };
const ENGLISH: NameLabels = { title: "Your name", name: "Name", save: "Save name", saving: "Saving…", saved: "Your name is saved.", failed: "Could not save your name. Try again.", cancel: "Cancel" };

/** Changes the signed-in person's own name. `url` takes PATCH {name}: staff and portal logins are separate accounts. */
export function NameForm({ url, name, labels = ENGLISH, onSaved, onCancel }: { url: string; name: string; labels?: NameLabels; onSaved?: () => void; onCancel?: () => void }) {
  const router = useRouter();
  const [value, setValue] = useState(name);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setState("saving");
    const ok = await fetch(url, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: value }) }).then((r) => r.ok, () => false);
    setState(ok ? "saved" : "failed");
    if (ok) { router.refresh(); onSaved?.(); }
  };
  return (
    <form className="gx-name" onSubmit={submit}>
      <h2>{labels.title}</h2>
      <label>{labels.name}<input value={value} onChange={(e) => { setValue(e.target.value); setState("idle"); }} autoComplete="name" maxLength={120} required /></label>
      <div aria-live="polite">{state === "saved" && <p className="ga-note">{labels.saved}</p>}{state === "failed" && <p className="ga-error">{labels.failed}</p>}</div>
      <div className="gx-name-actions">
        <button type="submit" className="ga-btn ga-btn-primary" disabled={state === "saving" || !value.trim() || value.trim() === name}><Check size={15} aria-hidden="true" />{state === "saving" ? labels.saving : labels.save}</button>
        {onCancel && <button type="button" className="ga-btn ga-btn-ghost" onClick={onCancel}>{labels.cancel}</button>}
      </div>
    </form>
  );
}

/** A round button that opens the form in a dialog. */
export function NameButton(props: { url: string; name: string; labels: NameLabels }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [opened, setOpened] = useState(0); // a fresh form each time
  const close = () => dialog.current?.close();
  return (
    <>
      <button type="button" className="gx-icon-round" aria-label={props.labels.title} title={props.labels.title} onClick={() => { setOpened((n) => n + 1); dialog.current?.showModal(); }}><UserPen size={18} aria-hidden="true" /></button>
      <dialog ref={dialog} className="gx-name-dialog" aria-label={props.labels.title}><NameForm key={opened} {...props} onSaved={close} onCancel={close} /></dialog>
    </>
  );
}
