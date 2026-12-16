import { createHmac, createSign, timingSafeEqual } from "node:crypto";
import { githubApp } from "@/lib/hosting/config";
import { callProvider, ProviderError } from "@/lib/hosting/provider-error";

/**
 * GitHub, read only, as a GitHub App installation: no personal tokens. Installation tokens last an hour, are asked for
 * with contents:read and metadata:read only, and stay in this process's memory.
 */
const API = "https://api.github.com";
const VERSION = "2026-03-10";

export type Installation = { id: number; account: { login: string }; repository_selection: string; suspended_at: string | null };
export type Repository = { id: number; name: string; private: boolean; default_branch: string; archived: boolean; owner: { id: number; login: string } };
export type Commit = { sha: string; message: string; date: string | null };

const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
function appJwt() {
  const { clientId, privateKey } = githubApp();
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iat: now - 60, exp: now + 540, iss: clientId })}`;
  try { return `${unsigned}.${createSign("RSA-SHA256").update(unsigned).sign(privateKey, "base64url")}`; }
  catch { throw new ProviderError("GitHub", "auth", "The GitHub App private key can't be read. Check GITHUB_APP_PRIVATE_KEY."); }
}

const request = (path: string, token: string, init: RequestInit = {}, accept = "application/vnd.github+json") =>
  callProvider("GitHub", `${API}${path}`, { ...init, headers: { accept, authorization: `Bearer ${token}`, "x-github-api-version": VERSION, "user-agent": "demo-hosting", ...(init.body ? { "content-type": "application/json" } : {}) } });

export const listInstallations = async () => (await request("/app/installations?per_page=100", appJwt())).json() as Promise<Installation[]>;
export const getInstallation = async (id: string | number) => (await request(`/app/installations/${id}`, appJwt())).json() as Promise<Installation>;

const tokens = new Map<string, { token: string; until: number }>();
/** Forget a token, e.g. after access was revoked. */
export const forgetToken = (installationId: string) => tokens.delete(installationId);
async function installationToken(id: string) {
  const known = tokens.get(id);
  if (known && known.until > Date.now()) return known.token;
  const res = await request(`/app/installations/${id}/access_tokens`, appJwt(), { method: "POST", body: JSON.stringify({ permissions: { contents: "read", metadata: "read" } }) });
  const body = await res.json() as { token: string; expires_at: string };
  tokens.set(id, { token: body.token, until: new Date(body.expires_at).getTime() - 5 * 60_000 });
  return body.token;
}
const read = async (installationId: string, path: string, accept?: string) => {
  try { return await request(path, await installationToken(installationId), {}, accept); }
  catch (error) { if (error instanceof ProviderError && error.kind === "auth") forgetToken(installationId); throw error; }
};

const MAX_REPOSITORIES = 2_000;
export async function listRepositories(installationId: string) {
  const all: Repository[] = [];
  for (let page = 1; all.length < MAX_REPOSITORIES; page++) {
    const body = await (await read(installationId, `/installation/repositories?per_page=100&page=${page}`)).json() as { repositories: Repository[] };
    all.push(...body.repositories);
    if (body.repositories.length < 100) break;
  }
  return all;
}

type Repo = { installationId: string; owner: string; name: string };
const at = (r: Repo) => `/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;
/** "." and ".." would lead to another address, perhaps another repository, so they count as "does not exist". */
const refPath = (ref: string) => {
  const parts = ref.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) throw new ProviderError("GitHub", "missing", "That branch or file does not exist.");
  return parts.map(encodeURIComponent).join("/");
};

export const getRepository = async (r: Repo) => (await read(r.installationId, at(r))).json() as Promise<Repository>;

/** Branch names, up to 300: enough to choose from, without walking a huge list. */
export async function listBranches(r: Repo) {
  const names: string[] = [];
  for (let page = 1; page <= 3; page++) {
    const rows = await (await read(r.installationId, `${at(r)}/branches?per_page=100&page=${page}`)).json() as { name: string }[];
    names.push(...rows.map((b) => b.name));
    if (rows.length < 100) break;
  }
  return names;
}

/** The newest commit on a branch, or null when the branch does not exist. */
export async function branchHead(r: Repo, branch: string): Promise<Commit | null> {
  try {
    const b = await (await read(r.installationId, `${at(r)}/branches/${refPath(branch)}`)).json() as { commit: { sha: string; commit?: { message?: string; committer?: { date?: string } } } };
    return { sha: b.commit.sha, message: firstLine(b.commit.commit?.message), date: b.commit.commit?.committer?.date ?? null };
  } catch (error) { if (error instanceof ProviderError && error.kind === "missing") return null; throw error; }
}
export const firstLine = (message: unknown) => (typeof message === "string" ? message.split("\n")[0].trim().slice(0, 160) : "");

/** Every file path at a commit. `truncated` = the repository is too big for GitHub to list in one answer. */
export async function listFiles(r: Repo, sha: string) {
  const body = await (await read(r.installationId, `${at(r)}/git/trees/${sha}?recursive=1`)).json() as { truncated: boolean; tree: { path: string; type: string; size?: number }[] };
  return { truncated: body.truncated, files: body.tree.filter((f) => f.type === "blob").map((f) => ({ path: f.path, size: f.size ?? 0 })) };
}
/** A small text file, as data. Nothing from a repository is ever run here. */
export const readFile = async (r: Repo, path: string, sha: string) => (await read(r.installationId, `${at(r)}/contents/${refPath(path)}?ref=${sha}`, "application/vnd.github.raw+json")).text();

/** Checks X-Hub-Signature-256 over the exact bytes GitHub sent. */
export function validSignature(body: Buffer, header: string | null) {
  const { webhookSecret } = githubApp();
  if (!webhookSecret || !header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", webhookSecret).update(body).digest();
  const given = Buffer.from(header.slice(7), "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}
