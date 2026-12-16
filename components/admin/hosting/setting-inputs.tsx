"use client";

import type { ComponentProps } from "react";
import type { HostingView } from "@/lib/hosting/view";

/** The deployment inputs that the New demo form and the settings of a deployed demo share. */

/** Who can open the demo. Only admins may choose Public (the server checks too). */
export function PrivacyChoice({ value, onChange, admin, privateReady = true }: { value: HostingView["visibility"]; onChange: (v: HostingView["visibility"]) => void; admin: boolean; privateReady?: boolean }) {
  return (
    <fieldset className="gi-fieldset">
      <legend>Who can open it</legend>
      <label className="gi-check">
        <input type="radio" name="visibility" value="PRIVATE" checked={value === "PRIVATE"} onChange={() => onChange("PRIVATE")} />
        <span><strong>Private</strong><small className="ga-muted">Admins, the demo&apos;s owner, and its guests while their access is running. Each signs in with a one-time code sent by email.</small></span>
      </label>
      {admin
        ? <label className="gi-check">
          <input type="radio" name="visibility" value="PUBLIC" checked={value === "PUBLIC"} onChange={() => onChange("PUBLIC")} />
          <span><strong>Public</strong><small className="ga-muted">Anyone with the link can open it, without signing in. Guest dates do not apply.</small></span>
        </label>
        : <p className="ga-muted ga-small">Only an admin can make a demo public.</p>}
      {value === "PRIVATE" && !privateReady && <p className="ga-error" role="alert">Private demos are not ready yet. {admin ? "Check Cloudflare in Settings, Integrations." : "Ask an admin to check Cloudflare in Settings."}</p>}
    </fieldset>
  );
}

type InputProps = ComponentProps<"input">;
/** Build command and output folder. A server app has no output folder to choose. */
export function BuildInputs({ kind, command, output }: { kind: HostingView["kind"] | null; command: InputProps; output: InputProps }) {
  return (
    <div className="ga-form-row">
      <label><span>Build command</span><input maxLength={300} autoComplete="off" spellCheck={false} placeholder="No build" {...command} /></label>
      {kind !== "WORKER" && <label><span>Output folder</span><input maxLength={200} autoComplete="off" spellCheck={false} placeholder="dist" {...output} /></label>}
    </div>
  );
}
