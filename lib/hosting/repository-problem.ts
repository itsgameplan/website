/** A repository with the state of its GitHub connection, and why it can't be used. No imports, so reads and the worker can share it. */
export type RepositoryRow = { id: string; installation_id: string; owner_id: string; owner: string; name: string; private: boolean; default_branch: string; archived: boolean; available: boolean; demo_allowed: boolean; installation_status: string };

/** Why a repository can't be used now, or null. Checked again on every use, not only when it was chosen. */
export function repositoryProblem(r: Pick<RepositoryRow, "installation_status" | "available" | "archived" | "demo_allowed">) {
  if (r.installation_status === "SUSPENDED") return "The GitHub connection is paused. An admin needs to resume the app in GitHub.";
  if (r.installation_status !== "CONNECTED") return "GitHub is no longer connected. An admin needs to reconnect it in Settings.";
  if (!r.available) return "GitHub no longer lets us read this repository. It may have been deleted, moved or taken off the app.";
  if (r.archived) return "This repository is archived in GitHub.";
  if (!r.demo_allowed) return "This repository is not approved for demos. An admin approves it in Settings.";
  return null;
}
