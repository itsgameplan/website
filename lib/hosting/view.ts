import type { HostingKind } from "@/lib/hosting/detect";

/** What the Demos page knows about a deployed demo. Shared with the browser: no account ids, resource ids or secrets. */
export type HostingState = "ACTIVE" | "DISCONNECTED" | "UNPUBLISHED" | "DELETING" | "DELETED";
export type DeploymentStatus = "QUEUED" | "BUILDING" | "READY" | "FAILED" | "CANCELLED";
export type DeploymentView = {
  id: number; status: DeploymentStatus; trigger: "FIRST" | "PUSH" | "REDEPLOY" | "RETRY"; branch: string; commit: string | null; message: string;
  failure: string | null; by: string | null; live: boolean; createdAt: string; finishedAt: string | null;
};
export type HostingView = {
  state: HostingState; visibility: "PRIVATE" | "PUBLIC"; kind: HostingKind;
  /** the privacy check found that a private address opens without signing in */ exposed: boolean;
  repository: string; repositoryUrl: string;
  /** why updates can't reach it, e.g. GitHub access was removed */ repositoryProblem: string | null;
  branch: string; framework: string; rootDir: string; buildCommand: string; outputDir: string;
  /** the newest attempt, whatever came of it */ latest: DeploymentView | null;
  /** the version visitors get */ live: DeploymentView | null;
  problem: string | null;
  /** waiting for the background worker for more than two minutes */ stalled: boolean;
};

export type HostingStatus = { key: "live" | "working" | "failed" | "off" | "warn"; label: string; note: string | null };

/** One label for a demo. The newest attempt and the live version are separate facts: a failed update leaves the demo up. */
export function hostingStatus(h: HostingView, archived = false): HostingStatus {
  if (h.state === "DELETED") return { key: "off", label: "Hosting deleted", note: null };
  if (h.state === "DELETING") return h.problem ? { key: "failed", label: "Deletion not finished", note: h.problem } : { key: "working", label: "Deleting…", note: null };
  if (h.exposed && h.live) return { key: "failed", label: "Not private", note: "This address opens without signing in. Delete the hosting, or ask an admin to check Cloudflare Access." };
  if (archived || h.state === "UNPUBLISHED") return { key: "off", label: archived ? "Archived" : "Unpublished", note: h.problem };
  const latest = h.latest;
  const stalled = h.stalled ? "Waiting for the background worker. An admin should check that it is running." : null;
  if (latest?.status === "QUEUED") return { key: "working", label: h.live ? "Update queued" : "Queued", note: stalled ?? h.problem };
  if (latest?.status === "BUILDING") return { key: "working", label: h.live ? "Updating…" : "Building…", note: null };
  if (latest?.status === "FAILED") return { key: "failed", label: h.live ? "Update failed" : "Failed", note: `${latest.failure ?? "The deployment failed."}${h.live ? " The last working version is still online." : ""}` };
  if (!h.live) return { key: "off", label: "Not deployed", note: h.problem };
  if (h.state === "DISCONNECTED") return { key: "live", label: "Live, updates off", note: h.problem };
  if (h.problem || h.repositoryProblem) return { key: "warn", label: "Live", note: h.problem ?? h.repositoryProblem };
  return { key: "live", label: "Live", note: null };
}

/** Something is under way, so the page should look again soon. */
export const isWorking = (h: HostingView | null | undefined) =>
  Boolean(h && (h.state === "DELETING" || (h.state !== "DELETED" && (h.latest?.status === "QUEUED" || h.latest?.status === "BUILDING"))));
