"use client";

import { useRef, useState, type FormEvent } from "react";
import { Download, FileSignature, Upload } from "lucide-react";
import { rise } from "@/components/admin/motion";
import { DOCUMENT_ACCEPT, type ProjectDocument } from "@/components/admin/project-documents";
import { ErrorLine, api, useLoad } from "@/components/admin/workspace-shared";
import { formatDate } from "@/lib/format";

type Save = (body: Record<string, unknown>) => Promise<boolean>;

/** The paperwork of a contract: when it was signed, and the signed document. Saved apart from the amounts. */
export function SignedContractCard({ projectId, signatureDate, document, readOnly, pending, onUploading, onSave }: {
  projectId: string; signatureDate: string | null; document: { id: string; name: string } | null;
  readOnly: boolean; pending: boolean; onUploading: (uploading: boolean) => void; onSave: Save;
}) {
  const [signed, setSigned] = useState(signatureDate ?? "");
  const dirty = signed !== (signatureDate ?? "");
  const detach = () => { if (confirm("Detach this document from the contract? The file stays in the project's documents, visible only to people with finance access.")) void onSave({ documentId: null }); };
  return (
    <section className="gx-card gx-glass gx-rise gx-signed" style={rise(2)} aria-labelledby="signed-contract">
      <header className="gx-card-head"><span className="gx-card-icon"><FileSignature size={16} /></span><h2 id="signed-contract">Signed contract</h2></header>
      {readOnly
        ? <div className="gx-signed-doc"><span>Signed on</span><strong>{signatureDate ? formatDate(signatureDate) : "Not recorded"}</strong></div>
        : <form className="gx-signed-row" onSubmit={(e) => { e.preventDefault(); void onSave({ signatureDate: signed || null }); }}>
          <label>Signed on<input type="date" value={signed} disabled={pending} onChange={(e) => setSigned(e.target.value)} /></label>
          {dirty && <button className="ga-btn ga-btn-primary" disabled={pending}>Save date</button>}
        </form>}
      {document
        ? <div className="gx-signed-doc"><span>Document</span>
          <a href={`/api/admin/projects/${projectId}/documents/${document.id}`} download><Download size={13} aria-hidden="true" /> {document.name}</a>
          {!readOnly && <div><button type="button" className="ga-link-btn" disabled={pending} onClick={detach}>Detach</button></div>}
        </div>
        : readOnly ? <p className="ga-muted ga-small">No document attached.</p>
          : <AttachDocument projectId={projectId} pending={pending} onUploading={onUploading} onSave={onSave} />}
      <p className="ga-muted ga-small">The document is visible only to people with finance access.</p>
    </section>
  );
}

/** Upload the signed contract, or choose a file that is already on the project. */
function AttachDocument({ projectId, pending, onUploading, onSave }: { projectId: string; pending: boolean; onUploading: (uploading: boolean) => void; onSave: Save }) {
  const path = `/api/admin/projects/${projectId}/documents`;
  const { data, error: listError, reload } = useLoad<{ documents: ProjectDocument[] }>(path);
  const [picked, setPicked] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const busyRef = useRef(false);
  const documents = data?.documents ?? [];

  async function upload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busyRef.current) return;
    const form = new FormData(e.currentTarget);
    form.set("description", "Signed contract"); form.set("financeOnly", "1");
    busyRef.current = true; setSending(true); onUploading(true); setError("");
    try {
      const { id } = await api<{ id: string }>(path, { method: "POST", body: form });
      // the file is stored; if attaching it fails it stays selected below, so trying again doesn't upload it twice
      if (!(await onSave({ documentId: String(id) }))) { setPicked(String(id)); reload(); setError("The file was uploaded but not attached. Choose Attach to try again."); }
    } catch (err) { setError((err as Error).message); }
    finally { busyRef.current = false; setSending(false); onUploading(false); }
  }
  return <>
    <form className="gx-signed-row" onSubmit={upload}>
      <label>Upload the signed contract<input name="file" type="file" required accept={DOCUMENT_ACCEPT} disabled={pending} /></label>
      <button className="ga-btn ga-btn-ghost" disabled={pending}><Upload size={14} aria-hidden="true" />{sending ? "Uploading…" : "Upload"}</button>
    </form>
    {documents.length > 0 && <form className="gx-signed-row" onSubmit={(e) => { e.preventDefault(); setError(""); void onSave({ documentId: picked }); }}>
      <label>Or use a project document<select required value={picked} disabled={pending} onChange={(e) => setPicked(e.target.value)}>
        <option value="">Choose a document</option>
        {documents.map((d) => <option key={d.id} value={d.id}>{d.original_name}</option>)}
      </select></label>
      <button className="ga-btn ga-btn-ghost" disabled={pending || !picked}>Attach</button>
    </form>}
    {picked && !documents.find((d) => d.id === picked)?.finance_only && <p className="ga-muted ga-small">Attaching it hides the file from everyone without finance access.</p>}
    <ErrorLine message={error || listError} />
  </>;
}
