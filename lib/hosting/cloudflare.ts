import { cloudflareAccount, hostingFlags } from "@/lib/hosting/config";
import { callProvider, ProviderError } from "@/lib/hosting/provider-error";
import { firstLine } from "@/lib/hosting/github";
import type { HostingKind } from "@/lib/hosting/detect";

/**
 * Cloudflare: Pages for static sites, Workers Builds for server-rendered apps, Access for privacy. Cloudflare builds from
 * GitHub itself and is the only thing that starts a build on a push; we never do that as well.
 * Documentation used: docs/admin-upgrade/DEPLOYMENT_ARCHITECTURE.md.
 */
export type HostedApp = {
  resourceName: string; resourceId: string | null;
  repository: { id: string; ownerId: string; owner: string; name: string };
  branch: string; rootDir: string; buildCommand: string; outputDir: string;
};
export type ProviderBuild = { id: string; status: "QUEUED" | "BUILDING" | "READY" | "FAILED" | "CANCELLED"; pushed: boolean; commit: string | null; message: string; url: string | null; createdAt: Date; finishedAt: Date | null; failure: string | null };
export interface HostingProvider {
  /** creates the resource with automatic builds off, or finds the one a stopped attempt already made */
  create(app: HostedApp): Promise<{ resourceId: string; host: string }>;
  /** makes the provider's settings match ours; `auto` = build on every push */
  configure(app: HostedApp, auto: boolean): Promise<void>;
  startBuild(app: HostedApp): Promise<ProviderBuild>;
  /** the newest builds of the demo's own branch */
  builds(app: HostedApp): Promise<ProviderBuild[]>;
  /** removes this demo's resource only; already gone counts as done */
  remove(app: HostedApp): Promise<void>;
}

const readCodes = (body: unknown) => ((body as { errors?: { code?: unknown }[] } | null)?.errors ?? []).map((e) => Number(e?.code)).filter(Number.isFinite).slice(0, 3);
async function cf<T>(path: string, init: { method?: string; json?: unknown; form?: FormData; token?: string } = {}) {
  const account = cloudflareAccount();
  const res = await callProvider("Cloudflare", `https://api.cloudflare.com/client/v4/accounts/${account.accountId}${path}`, {
    method: init.method ?? "GET", body: init.form ?? (init.json === undefined ? undefined : JSON.stringify(init.json)),
    headers: { authorization: `Bearer ${init.token ?? account.token}`, ...(init.json === undefined ? {} : { "content-type": "application/json" }) },
  }, readCodes);
  return ((await res.json().catch(() => null)) as { result?: T } | null)?.result as T;
}
export const missingIsNull = async <T>(p: Promise<T>) => { try { return await p; } catch (e) { if (e instanceof ProviderError && e.kind === "missing") return null; throw e; } };

/** Every name we create looks like this, and nothing else is ever changed or deleted. */
const OURS = /^gpdemo-[1-9]\d*-[0-9a-f]{10}$/;
const owned = (app: HostedApp) => { if (!OURS.test(app.resourceName)) throw new ProviderError("Cloudflare", "rejected", "This resource was not made for a demo, so it is left alone."); return app.resourceName; };
const taken = () => new ProviderError("Cloudflare", "rejected", "Cloudflare already has something with this demo's name that belongs to another repository.");

// ── Pages ────────────────────────────────────────────────────────────────────────────────────────────────────────────
type PagesProject = { id: string; name: string; subdomain: string; source?: { config?: { repo_id?: string | number; owner?: string; repo_name?: string } } };
type PagesDeployment = { id: string; url: string; created_on: string; is_skipped?: boolean; latest_stage?: { name: string; status: string; ended_on?: string | null }; deployment_trigger?: { type?: string; metadata?: { commit_hash?: string; commit_message?: string } } };

const STEP: Record<string, string> = { queued: "Cloudflare could not start the build.", initialize: "Cloudflare could not start the build.", clone_repo: "Cloudflare could not read the repository. Check that Cloudflare's own GitHub app may use it.", build: "The build failed. A developer can see why in Cloudflare.", deploy: "The site was built but could not be published. Check the output folder." };
function pagesBuild(d: PagesDeployment): ProviderBuild {
  const { name = "queued", status = "active", ended_on } = d.latest_stage ?? {};
  const state = d.is_skipped || status === "canceled" || status === "skipped" ? "CANCELLED" : status === "failure" ? "FAILED" : name === "deploy" && status === "success" ? "READY" : name === "queued" ? "QUEUED" : "BUILDING";
  return {
    id: d.id, status: state, pushed: d.deployment_trigger?.type === "github:push", commit: d.deployment_trigger?.metadata?.commit_hash || null, message: firstLine(d.deployment_trigger?.metadata?.commit_message),
    url: /^https:\/\/[\w.-]+\.pages\.dev\/?$/.test(d.url ?? "") ? d.url : null, createdAt: new Date(d.created_on),
    finishedAt: state === "QUEUED" || state === "BUILDING" ? null : new Date(ended_on ?? Date.now()), failure: state === "FAILED" ? STEP[name] ?? STEP.build : null,
  };
}
const pagesSource = (app: HostedApp, auto: boolean) => ({
  type: "github",
  config: { owner: app.repository.owner, owner_id: app.repository.ownerId, repo_id: app.repository.id, repo_name: app.repository.name, production_branch: app.branch, production_deployments_enabled: auto, preview_deployment_setting: "none", pr_comments_enabled: false },
});
const pagesSettings = (app: HostedApp, auto: boolean) => ({ production_branch: app.branch, build_config: { build_command: app.buildCommand, destination_dir: app.outputDir, root_dir: app.rootDir }, source: pagesSource(app, auto) });

const pages: HostingProvider = {
  async create(app) {
    const name = owned(app);
    const found = async () => {
      const p = await missingIsNull(cf<PagesProject>(`/pages/projects/${name}`));
      if (p && String(p.source?.config?.repo_id ?? app.repository.id) !== app.repository.id) throw taken();
      return p;
    };
    const project = await found() ?? await cf<PagesProject>("/pages/projects", { method: "POST", json: { name, ...pagesSettings(app, false) } });
    if (!/^[\w-]+\.pages\.dev$/.test(project.subdomain)) throw new ProviderError("Cloudflare", "temporary", "Cloudflare has not given the demo an address yet.");
    return { resourceId: project.id, host: project.subdomain };
  },
  async configure(app, auto) { await cf(`/pages/projects/${owned(app)}`, { method: "PATCH", json: pagesSettings(app, auto) }); },
  async startBuild(app) {
    const form = new FormData(); form.set("branch", app.branch);
    return pagesBuild(await cf<PagesDeployment>(`/pages/projects/${owned(app)}/deployments`, { method: "POST", form }));
  },
  async builds(app) { return (await cf<PagesDeployment[]>(`/pages/projects/${owned(app)}/deployments?env=production&page=1&per_page=20`) ?? []).map(pagesBuild); },
  async remove(app) {
    const path = `/pages/projects/${owned(app)}`;
    try { await missingIsNull(cf(path, { method: "DELETE" })); }
    catch (error) {
      if (!(error instanceof ProviderError) || error.kind !== "rejected") throw error;
      // a project with over 100 deployments can't be deleted at once: take some away and come back
      const old = await cf<PagesDeployment[]>(`${path}/deployments?page=1&per_page=20`) ?? [];
      let removed = 0;
      for (const d of old) try { await missingIsNull(cf(`${path}/deployments/${encodeURIComponent(d.id)}?force=true`, { method: "DELETE" })); removed++; } catch (e) { if (!(e instanceof ProviderError) || e.kind !== "rejected") throw e; /* the live one goes with the project */ }
      if (!removed) throw error;
      throw new ProviderError("Cloudflare", "temporary", "Removing old versions before the demo's hosting can be deleted.");
    }
  },
};

// ── Workers Builds ───────────────────────────────────────────────────────────────────────────────────────────────────
type WorkerBuild = { build_uuid: string; status: string; build_outcome: string | null; created_on: string; stopped_on?: string | null; build_trigger_metadata?: { branch?: string; commit_hash?: string; commit_message?: string; build_trigger_source?: string } };
function workerBuild(b: WorkerBuild): ProviderBuild {
  const done = b.status === "stopped", outcome = b.build_outcome;
  const state = !done ? (b.status === "queued" ? "QUEUED" : "BUILDING") : outcome === "success" ? "READY" : outcome === "skipped" || outcome === "cancelled" ? "CANCELLED" : "FAILED";
  const m = b.build_trigger_metadata;
  return { id: b.build_uuid, status: state, pushed: /push/i.test(m?.build_trigger_source ?? ""), commit: m?.commit_hash || null, message: firstLine(m?.commit_message), url: null, createdAt: new Date(b.created_on), finishedAt: done ? new Date(b.stopped_on ?? Date.now()) : null, failure: state === "FAILED" ? (outcome === "terminated" ? "Cloudflare stopped the build because it ran too long." : STEP.build) : null };
}
const PLACEHOLDER = `export default { fetch() { return new Response("This demo is being prepared.", { status: 503 }); } };`;
/** Workers Builds accepts only a token that belongs to a person. */
const builds = <T>(path: string, init: { method?: string; json?: unknown } = {}) => cf<T>(`/builds${path}`, { ...init, token: cloudflareAccount().buildsToken });
const workerTag = async (name: string) => (await cf<{ id: string; tag?: string }[]>("/workers/scripts") ?? []).find((s) => s.id === name)?.tag ?? null;

const workers: HostingProvider = {
  async create(app) {
    const name = owned(app);
    const sub = (await cf<{ subdomain?: string }>("/workers/subdomain"))?.subdomain;
    if (!sub || !/^[\w-]+$/.test(sub)) throw new ProviderError("Cloudflare", "rejected", "The Cloudflare account has no workers.dev address yet. An admin sets it up once in Cloudflare.");
    let tag = await workerTag(name);
    if (!tag) {
      const form = new FormData();
      form.set("metadata", new Blob([JSON.stringify({ main_module: "index.js", compatibility_date: "2026-01-01" })], { type: "application/json" }));
      form.set("index.js", new Blob([PLACEHOLDER], { type: "application/javascript+module" }), "index.js");
      await cf(`/workers/scripts/${name}`, { method: "PUT", form });
      tag = await workerTag(name);
    }
    if (!tag) throw new ProviderError("Cloudflare", "temporary", "Cloudflare has not finished creating the demo yet.");
    await cf(`/workers/scripts/${name}/subdomain`, { method: "POST", json: { enabled: true, previews_enabled: false } });
    return { resourceId: tag, host: `${name}.${sub}.workers.dev` };
  },
  // builds on push are documented as on while a repository is connected, so off = not connected
  async configure(app, auto) {
    owned(app);
    if (!app.resourceId) throw new ProviderError("Cloudflare", "temporary", "Cloudflare has not finished creating the demo yet.");
    await missingIsNull(builds(`/workers/${app.resourceId}`, { method: "DELETE" }));
    if (!auto) return;
    const { buildTokenUuid } = cloudflareAccount();
    const settings = { build_command: app.buildCommand, deploy_command: "npx wrangler deploy", root_directory: `/${app.rootDir}`, build_token_uuid: buildTokenUuid, environment_variables: {} };
    await builds("/workers", { method: "POST", json: {
      script_tag: app.resourceId, previews_enabled: false, production_settings: settings, previews_base_config: { ...settings, deploy_command: "npx wrangler preview" },
      git_repository: { provider_type: "github", provider_account_id: app.repository.ownerId, provider_account_name: app.repository.owner, repo_id: app.repository.id, repo_name: app.repository.name, branch: app.branch },
    } });
  },
  async startBuild(app) { owned(app); return workerBuild(await builds<WorkerBuild>(`/workers/${app.resourceId}/builds`, { method: "POST", json: { branch: app.branch } })); },
  async builds(app) {
    const rows = await missingIsNull(builds<WorkerBuild[]>(`/workers/${app.resourceId}/builds?page=1&per_page=20`)) ?? [];
    return rows.filter((b) => (b.build_trigger_metadata?.branch ?? app.branch) === app.branch).map(workerBuild);
  },
  async remove(app) {
    const name = owned(app);
    if (app.resourceId) await missingIsNull(builds(`/workers/${app.resourceId}`, { method: "DELETE" }));
    await missingIsNull(cf(`/workers/scripts/${name}?force=true`, { method: "DELETE" }));
  },
};

export const hostingProvider = (kind: HostingKind): HostingProvider => (kind === "STATIC" ? pages : workers);

// ── Access (privacy) ─────────────────────────────────────────────────────────────────────────────────────────────────
type AccessApp = { id: string; name?: string; domain?: string; policies?: { decision?: string; include?: { email?: { email?: string } }[] }[] };

/** The main address and every other address Cloudflare gives the same site (old versions, branches). */
export const addresses = (kind: HostingKind, host: string) => [host, kind === "STATIC" ? `*.${host}` : `*-${host}`];

const findAccess = async (name: string) => (await cf<AccessApp[]>(`/access/apps?name=${name}&exact=true`) ?? []).find((a) => a.name === name)?.id ?? null;

/**
 * Lets only `emails` in (they prove it with a one-time code); an empty list closes the site to everyone.
 * Checks the answer, because a privacy change that did not take must not look as if it did.
 */
export async function protect(kind: HostingKind, name: string, host: string, appId: string | null, emails: string[]) {
  if (!OURS.test(name)) throw taken();
  const policy = emails.length ? { name: "People with access", decision: "allow", include: emails.map((email) => ({ email: { email } })) } : { name: "Closed", decision: "deny", include: [{ everyone: {} }] };
  const body = { type: "self_hosted", name, domain: host, destinations: addresses(kind, host).map((uri) => ({ type: "public", uri })), session_duration: "24h", app_launcher_visible: false, policies: [{ ...policy, precedence: 1 }] };
  // a stopped attempt may have made it already
  const id = appId ?? await findAccess(name);
  const saved = (id ? await missingIsNull(cf<AccessApp>(`/access/apps/${id}`, { method: "PUT", json: body })) : null) ?? await cf<AccessApp>("/access/apps", { method: "POST", json: body });
  const now = saved.policies ?? [];
  const allowed = now.filter((p) => p.decision !== "deny").flatMap((p) => (p.include ?? []).map((i) => i.email?.email?.toLowerCase() ?? "*"));
  if (!saved.id || !now.length || allowed.length !== emails.length || allowed.some((e) => !emails.includes(e))) throw new ProviderError("Cloudflare", "temporary", "Cloudflare has not confirmed who may open this demo. It will be tried again.");
  return saved.id;
}
/** Ends open visits, so somebody who was removed has to sign in again (and can't). */
export const endSessions = (appId: string) => missingIsNull(cf(`/access/apps/${appId}/revoke_tokens`, { method: "POST" }));
/** Without an id it looks by name: a rule whose creation was never confirmed to us. */
export async function unprotect(name: string, appId: string | null) {
  const id = appId ?? await findAccess(name);
  if (id) await missingIsNull(cf(`/access/apps/${id}`, { method: "DELETE" }));
}

/** Does the address ask a stranger to sign in? null = could not tell. */
export async function isProtected(url: string): Promise<boolean | null> {
  try {
    const res = await fetch(url, { redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(10_000) });
    const to = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && to) return new URL(to, url).hostname.endsWith(".cloudflareaccess.com");
    return res.status === 401 || res.status === 403 ? true : res.status >= 500 ? null : false;
  } catch { return null; }
}

/** Reads only: is the account reachable, and what can it do? */
export async function checkCloudflare() {
  const can = async (p: Promise<unknown>) => { try { await p; return true; } catch (e) { if (e instanceof ProviderError && !e.retryable) return false; throw e; } };
  const [pagesOk, access, pin] = await Promise.all([
    can(cf("/pages/projects?page=1&per_page=1")), can(cf("/access/apps?page=1&per_page=1")),
    cf<{ type?: string }[]>("/access/identity_providers").then((l) => (l ?? []).some((p) => p.type === "onetimepin")).catch((e) => { if (e instanceof ProviderError && !e.retryable) return false; throw e; }),
  ]);
  const workersOk = hostingFlags().workers && await can(Promise.all([cf("/workers/subdomain"), builds("/tokens")]));
  return { pages: pagesOk, access, pin, workers: workersOk };
}
