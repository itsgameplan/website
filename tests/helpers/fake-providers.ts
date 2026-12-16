/**
 * A stateful, in-memory GitHub and Cloudflare behind globalThis.fetch. The real clients (lib/hosting/github.ts and
 * cloudflare.ts) run against it. It answers only the addresses those clients are meant to use; anything else is written
 * to `unknown`, which helpers/wave3.ts checks after every test, because the clients turn a thrown error into "try again".
 * Nothing finishes by itself: a build ends when the test says so. All credentials are invented and contain MARK.
 */
import { createHash, createVerify, generateKeyPairSync, randomUUID } from "node:crypto";

export const MARK = "ZZSECRETZZ";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
/** Pieces of the key, as they would look in a leak (the PEM itself, and the base64 of it in the variable). */
export const KEY_MARKS = [PEM.split("\n")[5], Buffer.from(PEM).toString("base64").slice(200, 260)];
export const ENV = {
  DEMO_HOSTING_ENABLED: "true", GITHUB_APP_CLIENT_ID: `Iv1.${MARK}client`, GITHUB_APP_SLUG: "gameplan-demos", GITHUB_APP_PRIVATE_KEY: Buffer.from(PEM).toString("base64"), GITHUB_APP_WEBHOOK_SECRET: `${MARK}-webhook-secret-0001`,
  CLOUDFLARE_DEMO_ACCOUNT_ID: `acc${MARK}`, CLOUDFLARE_DEMO_API_TOKEN: `${MARK}-cf-api`, CLOUDFLARE_DEMO_BUILDS_TOKEN: `${MARK}-cf-builds`, CLOUDFLARE_DEMO_BUILD_TOKEN_UUID: `${MARK}-cf-build-uuid`,
};

type Files = Record<string, string>;
export type Repo = { id: number; installation: number; owner: { id: number; login: string }; name: string; private: boolean; default_branch: string; archived: boolean; gone: boolean; branches: Record<string, string>; commits: Record<string, { message: string; date: string; files: Files }> };
export type Build = { id: string; name: string; branch: string; commit: string; message: string; created: number; stage: "queued" | "build" | "done"; outcome: "success" | "failure" | "canceled" | null; trigger: "push" | "api" };
export type Pages = { id: string; name: string; subdomain: string; production_branch: string; source: { config: Record<string, unknown> }; build_config: { build_command: string; destination_dir: string; root_dir: string } };
export type Access = { id: string; name: string; destinations: { uri: string }[]; policies: { decision: string; include: { email?: { email: string } }[] }[]; revoked: number };
type Failure = { match: RegExp; times: number; status?: number; headers?: Record<string, string>; /** it is done, but the answer is lost */ lost?: boolean; /** it never arrives */ down?: boolean };

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const ok = (result: unknown) => json({ success: true, errors: [], result });
const no = (status: number, code = 10000) => json({ success: false, errors: [{ code, message: `account acc${MARK} refused` }], result: null }, status);

export function fakeProviders() {
  const installations = new Map<number, { id: number; login: string; selection: string; suspended: boolean }>();
  const repos = new Map<number, Repo>(), tokens = new Map<string, number>();
  const pages = new Map<string, Pages>(), scripts = new Map<string, string>(), access = new Map<string, Access>();
  /** repository connections of Workers Builds, by script tag */
  const connections = new Map<string, { repo_id: string; branch: string; settings: Record<string, unknown> }>();
  const builds: Build[] = [], log: { to: string; method: string; path: string; body: unknown }[] = [], unknown: string[] = [], failures: Failure[] = [];
  const hooks: { match: RegExp; run: () => unknown }[] = [];
  /** addresses that Access does not cover, as when a rule did not take */
  const leaky = new Set<string>();
  const options = { subdomainSuffix: "", pin: true, queued: false };
  let nextId = 5000, clock = 0;
  const tick = () => (clock = Math.max(clock + 1, Date.now()));
  const of = (name: string) => builds.filter((b) => b.name === name);

  function addInstallation(login: string) { const id = ++nextId; installations.set(id, { id, login, selection: "selected", suspended: false }); return id; }
  function addRepo(installation: number, name: string, files: Files = { "index.html": "<h1>Hi</h1>" }, extra: Partial<Repo> & { branch?: string } = {}) {
    const { branch = "main", ...rest } = extra;
    const repo: Repo = { id: ++nextId, installation, owner: { id: installation * 10, login: installations.get(installation)!.login }, name, private: true, default_branch: branch, archived: false, gone: false, branches: {}, commits: {}, ...rest };
    repos.set(repo.id, repo);
    if (Object.keys(files).length) push(repo, branch, files, "First version");
    return repo;
  }
  function start(name: string, branch: string, trigger: Build["trigger"], repoId: unknown) {
    const repo = repos.get(Number(repoId)), commit = repo?.branches[branch] ?? "";
    const build: Build = { name, branch, trigger, id: randomUUID(), commit, message: repo?.commits[commit]?.message ?? "", created: tick(), stage: options.queued ? "queued" : "build", outcome: null };
    builds.push(build);
    return build;
  }
  /** A commit arrives on a branch. Cloudflare builds it only where automatic builds are on for that branch. */
  function push(repo: Repo, branch: string, files: Files | null = null, message = "Change") {
    const sha = createHash("sha1").update(`${repo.id}|${branch}|${Object.keys(repo.commits).length}`).digest("hex");
    repo.commits[sha] = { message, date: new Date(tick()).toISOString(), files: files ?? repo.commits[repo.branches[branch]]?.files ?? {} };
    repo.branches[branch] = sha;
    for (const p of pages.values()) if (Number(p.source.config.repo_id) === repo.id && p.source.config.production_deployments_enabled && p.production_branch === branch) start(p.name, branch, "push", repo.id);
    for (const [tag, c] of connections) if (Number(c.repo_id) === repo.id && c.branch === branch) start(tag, branch, "push", repo.id);
    return sha;
  }
  const finish = (b: Build, outcome: Build["outcome"] = "success") => { b.stage = "done"; b.outcome = outcome; };

  // ── GitHub ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  function github(method: string, url: URL, headers: Headers, body: unknown): Response | null {
    const path = url.pathname, bearer = headers.get("authorization")?.replace("Bearer ", "") ?? "", page = Number(url.searchParams.get("page") ?? 1);
    const part = <T,>(all: T[]) => all.slice((page - 1) * 100, page * 100);
    const missing = () => json({ message: "Not Found" }, 404);
    if (path.startsWith("/app/")) {
      const [head, claims, sig] = bearer.split(".");
      if (!sig || !createVerify("RSA-SHA256").update(`${head}.${claims}`).verify(publicKey, sig, "base64url") || JSON.parse(Buffer.from(claims, "base64url").toString()).iss !== ENV.GITHUB_APP_CLIENT_ID) return json({ message: "Bad credentials" }, 401);
      const show = (i: { id: number; login: string; selection: string; suspended: boolean }) => ({ id: i.id, account: { login: i.login }, repository_selection: i.selection, suspended_at: i.suspended ? "2026-12-01T00:00:00Z" : null });
      if (method === "GET" && path === "/app/installations") return json(part([...installations.values()].map(show)));
      const [, id, wantsToken] = /^\/app\/installations\/(\d+)(\/access_tokens)?$/.exec(path) ?? [];
      if (!id || method !== (wantsToken ? "POST" : "GET")) return null;
      const found = installations.get(Number(id));
      if (!found) return missing();
      if (!wantsToken) return json(show(found));
      if (found.suspended) return json({ message: "This installation has been suspended" }, 403);
      const token = `ghs_${MARK}${randomUUID()}`;
      tokens.set(token, found.id);
      return json({ token, expires_at: new Date(Date.now() + 3_600_000).toISOString(), permissions: (body as { permissions: object }).permissions }, 201);
    }
    if (method !== "GET") return null;
    const installation = installations.get(tokens.get(bearer) ?? -1);
    if (!installation) return json({ message: "Bad credentials" }, 401);
    if (installation.suspended) return json({ message: "This installation has been suspended" }, 403);
    const mine = [...repos.values()].filter((r) => r.installation === installation.id && !r.gone);
    const show = (r: Repo) => ({ id: r.id, name: r.name, private: r.private, default_branch: r.default_branch, archived: r.archived, owner: r.owner });
    if (path === "/installation/repositories") return json({ total_count: mine.length, repositories: part(mine).map(show) });
    const [, owner, name, rest = ""] = /^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/.exec(path) ?? [];
    if (!name) return null;
    const repo = mine.find((r) => r.owner.login === decodeURIComponent(owner) && r.name === decodeURIComponent(name));
    if (!repo) return missing();
    if (!rest) return json(show(repo));
    if (rest === "/branches") return json(part(Object.keys(repo.branches)).map((b) => ({ name: b })));
    const [, kind, what] = /^\/(branches|git\/trees|contents)\/(.+)$/.exec(rest) ?? [];
    if (kind === "branches") {
      const sha = repo.branches[decodeURIComponent(what)], c = repo.commits[sha];
      return c ? json({ name: what, commit: { sha, commit: { message: `${c.message}\n\nDetails`, committer: { date: c.date } } } }) : missing();
    }
    if (kind === "git/trees") { const c = repo.commits[what]; return c ? json({ truncated: false, tree: Object.entries(c.files).map(([p, text]) => ({ path: p, type: "blob", size: text.length })) }) : missing(); }
    if (kind === "contents") { const text = repo.commits[url.searchParams.get("ref") ?? ""]?.files[decodeURIComponent(what)]; return text === undefined ? missing() : new Response(text); }
    return null;
  }

  // ── Cloudflare ─────────────────────────────────────────────────────────────────────────────────────────────────────
  const when = (t: number) => new Date(t).toISOString();
  const pagesView = (b: Build) => ({
    id: b.id, url: `https://${b.id.slice(0, 8)}.${pages.get(b.name)!.subdomain}`, created_on: when(b.created), is_skipped: false,
    latest_stage: b.stage === "done" ? { name: b.outcome === "success" ? "deploy" : "build", status: b.outcome, ended_on: when(Date.now()) } : { name: b.stage, status: "active", ended_on: null },
    deployment_trigger: { type: b.trigger === "push" ? "github:push" : "ad_hoc", metadata: { branch: b.branch, commit_hash: b.commit, commit_message: b.message } },
  });
  const workerView = (b: Build) => ({
    build_uuid: b.id, status: b.stage === "done" ? "stopped" : b.stage === "queued" ? "queued" : "running", build_outcome: b.outcome === "failure" ? "fail" : b.outcome === "canceled" ? "cancelled" : b.outcome, created_on: when(b.created), stopped_on: b.stage === "done" ? when(Date.now()) : null,
    build_trigger_metadata: { branch: b.branch, commit_hash: b.commit, commit_message: b.message, build_trigger_source: b.trigger === "push" ? "push_event" : "manual" },
  });
  function cloudflare(method: string, url: URL, headers: Headers, body: unknown): Response | null {
    const base = `/client/v4/accounts/${ENV.CLOUDFLARE_DEMO_ACCOUNT_ID}`;
    if (!url.pathname.startsWith(base)) return null;
    const path = url.pathname.slice(base.length), data = body as Record<string, unknown>, perPage = Number(url.searchParams.get("per_page") ?? 25);
    if (headers.get("authorization") !== `Bearer ${path.startsWith("/builds") ? ENV.CLOUDFLARE_DEMO_BUILDS_TOKEN : ENV.CLOUDFLARE_DEMO_API_TOKEN}`) return no(403);
    const is = (m: string, re: RegExp) => (method === m ? re.exec(path) : null);
    let m: RegExpExecArray | null;
    if (is("GET", /^\/pages\/projects$/)) return ok([...pages.values()].slice(0, perPage));
    if (is("POST", /^\/pages\/projects$/)) {
      const name = String(data.name);
      if (pages.has(name)) return no(409, 8000002);
      pages.set(name, { ...structuredClone(data), id: randomUUID(), subdomain: `${name}${options.subdomainSuffix}.pages.dev` } as Pages);
      return ok(pages.get(name));
    }
    if ((m = /^\/pages\/projects\/([\w-]+)(\/deployments)?(?:\/([\w-]+))?$/.exec(path))) {
      const [, name, deployments, id] = m, p = pages.get(name), list = of(name);
      const drop = (b: Build) => builds.splice(builds.indexOf(b), 1);
      if (!p) return no(404, 8000007);
      if (!deployments) {
        if (method === "GET") return ok(p);
        if (method === "PATCH") return ok(Object.assign(p, structuredClone(data)));
        if (method === "DELETE") { if (list.length > 100) return no(400, 8000076); pages.delete(name); list.forEach(drop); return ok(null); }
      } else if (id && method === "DELETE") {
        const b = list.find((x) => x.id === id);
        if (!b) return no(404);
        if (b === list.findLast((x) => x.outcome === "success")) return no(400, 8000034); // the live one
        drop(b); return ok(null);
      } else if (!id && method === "GET") return ok(list.reverse().slice(0, perPage).map(pagesView));
      else if (!id && method === "POST") return ok(pagesView(start(name, String(data.branch), "api", p.source.config.repo_id)));
      return null;
    }
    if (is("GET", /^\/workers\/subdomain$/)) return ok({ subdomain: "gpdemos" });
    if (is("GET", /^\/workers\/scripts$/)) return ok([...scripts].map(([id, tag]) => ({ id, tag })));
    if ((m = is("PUT", /^\/workers\/scripts\/([\w-]+)$/))) { if (!scripts.has(m[1])) scripts.set(m[1], randomUUID().replaceAll("-", "")); return ok({ id: m[1] }); }
    if ((m = is("DELETE", /^\/workers\/scripts\/([\w-]+)$/))) return scripts.delete(m[1]) ? ok(null) : no(404, 10007);
    if ((m = is("POST", /^\/workers\/scripts\/([\w-]+)\/subdomain$/))) return scripts.has(m[1]) ? ok(data) : no(404);
    if (is("GET", /^\/builds\/tokens$/)) return ok([]);
    if (is("POST", /^\/builds\/workers$/)) {
      const tag = String(data.script_tag), git = data.git_repository as { repo_id: string; branch: string };
      if (connections.has(tag)) return no(409);
      connections.set(tag, { repo_id: git.repo_id, branch: git.branch, settings: data.production_settings as Record<string, unknown> });
      return ok({});
    }
    if ((m = is("DELETE", /^\/builds\/workers\/(\w+)$/))) return connections.delete(m[1]) ? ok(null) : no(404);
    if ((m = is("GET", /^\/builds\/workers\/(\w+)\/builds$/))) return connections.has(m[1]) ? ok(of(m[1]).reverse().slice(0, perPage).map(workerView)) : no(404);
    if ((m = is("POST", /^\/builds\/workers\/(\w+)\/builds$/))) { const c = connections.get(m[1]); return c ? ok(workerView(start(m[1], String(data.branch), "api", c.repo_id))) : no(404); }
    if (is("GET", /^\/access\/identity_providers$/)) return ok(options.pin ? [{ type: "onetimepin" }] : []);
    if (is("GET", /^\/access\/apps$/)) return ok([...access.values()].filter((a) => !url.searchParams.has("name") || a.name === url.searchParams.get("name")));
    if (is("POST", /^\/access\/apps$/)) { const a = { ...structuredClone(data), id: randomUUID(), revoked: 0 } as Access; access.set(a.id, a); return ok(a); }
    if ((m = /^\/access\/apps\/([\w-]+)(\/revoke_tokens)?$/.exec(path))) {
      const a = access.get(m[1]);
      if (!a) return no(404, 12130);
      if (m[2]) { if (method !== "POST") return null; a.revoked++; return ok({}); }
      if (method === "PUT") return ok(Object.assign(a, structuredClone(data)));
      if (method === "DELETE") { access.delete(a.id); return ok({ id: a.id }); }
    }
    return null;
  }

  // ── A stranger opens an address ────────────────────────────────────────────────────────────────────────────────────
  const covers = (uri: string, host: string) => new RegExp(`^${uri.replaceAll(".", "\\.").replace("*", "[^.]+")}$`).test(host);
  const guard = (host: string) => (leaky.has(host) ? undefined : [...access.values()].find((a) => a.destinations.some((d) => covers(d.uri, host))));
  function visit(host: string) {
    if (!/\.(pages|workers)\.dev$/.test(host)) return null;
    if (guard(host)) return new Response(null, { status: 302, headers: { location: `https://gameplan.cloudflareaccess.com/cdn-cgi/access/login/${host}` } });
    const exists = [...pages.values()].some((p) => host === p.subdomain || host.endsWith(`.${p.subdomain}`)) || [...scripts.keys()].some((s) => host.endsWith(`${s}.gpdemos.workers.dev`));
    return new Response("<h1>site</h1>", { status: exists ? 200 : 404 });
  }
  /** May this person open the address? "anybody" = no sign-in is asked for. */
  const admits = (host: string, email: string) => { const a = guard(host); return !a ? "anybody" : a.policies.some((p) => p.decision === "allow" && p.include.some((i) => i.email?.email === email)); };

  async function fake(input: string | URL | Request, init: RequestInit = {}) {
    const url = new URL(input instanceof Request ? input.url : String(input)), method = (init.method ?? "GET").toUpperCase();
    const body = init.body instanceof FormData ? Object.fromEntries(init.body) : typeof init.body === "string" ? JSON.parse(init.body) : null;
    const to = url.hostname === "api.github.com" ? "github" : url.hostname === "api.cloudflare.com" ? "cloudflare" : "visit", line = `${method} ${url.hostname}${url.pathname}`;
    log.push({ to, method, path: url.pathname, body });
    const hook = hooks.findIndex((h) => h.match.test(line));
    if (hook >= 0) await hooks.splice(hook, 1)[0].run();
    const failure = failures.find((f) => f.times > 0 && f.match.test(line));
    if (failure) failure.times--;
    if (failure?.down) throw new TypeError("fetch failed");
    if (failure?.status) return json({ message: `no ${MARK}`, errors: [{ code: 1234, message: MARK }] }, failure.status, failure.headers);
    const answer = to === "github" ? github(method, url, new Headers(init.headers), body) : to === "cloudflare" ? cloudflare(method, url, new Headers(init.headers), body) : method === "GET" ? visit(url.hostname) : null;
    if (!answer) { unknown.push(line); throw new Error(`The fake does not know ${line}`); }
    if (failure?.lost) throw new DOMException("timed out", "TimeoutError");
    return answer;
  }
  return {
    installations, repos, pages, scripts, access, connections, builds, log, unknown, options, leaky,
    addInstallation, addRepo, push, finish, of, admits, start, fetch: fake as typeof fetch,
    /** The next requests matching "METHOD host/path" go wrong. */
    fail(match: RegExp, how: Omit<Failure, "match" | "times">, times = 1) { failures.push({ match, times, ...how }); },
    healthy() { failures.length = 0; hooks.length = 0; },
    /** Runs something at the moment a matching request arrives, e.g. a change made while the worker is busy. */
    during(match: RegExp, run: () => unknown) { hooks.push({ match, run }); },
    /** How many builds did we ask for ourselves? */
    asked: () => builds.filter((b) => b.trigger === "api").length,
  };
}
export type Fake = ReturnType<typeof fakeProviders>;
