/**
 * Works out how a repository would be built, by reading file names and a few small text files. Nothing is run, and the
 * files are treated as untrusted text: what is found here only ever becomes settings for Cloudflare's isolated builds.
 */
export type HostingKind = "STATIC" | "WORKER";
export type PackageManager = "npm" | "pnpm" | "yarn" | "bun";
export type Detection = {
  framework: string; packageManager: PackageManager | null;
  /** null = it can't be deployed automatically; `reason` says why */ kind: HostingKind | null;
  buildCommand: string; outputDir: string;
  reason: string | null; warnings: string[];
  /** names only, from .env.example and similar */ envNames: string[];
  /** other folders that look like an app, when this one doesn't */ folders: string[];
};
export type RepoFiles = { files: { path: string; size: number }[]; truncated: boolean; read: (path: string) => Promise<string> };

const MAX_FILE = 200_000;
const MANUAL = "You can still add the demo with its own link.";

/** "apps/web" from what was typed; null when it isn't a plain folder inside the repository. */
export function cleanFolder(raw: unknown): string | null {
  if (raw == null || raw === "") return "";
  if (typeof raw !== "string" || raw.length > 200) return null;
  const path = raw.trim().replace(/^\.?\/+|\/+$/g, "");
  return path === "" || path === "." ? "" : /^[\w@.+-]+(\/[\w@.+-]+)*$/.test(path) && !path.split("/").some((p) => p === ".." || p === ".") ? path : null;
}

export async function detect(repo: RepoFiles, rootDir = ""): Promise<Detection> {
  const prefix = rootDir ? `${rootDir}/` : "";
  const inRoot = new Map(repo.files.filter((f) => f.path.startsWith(prefix)).map((f) => [f.path.slice(prefix.length), f.size]));
  const has = (path: string) => inRoot.has(path);
  const some = (re: RegExp) => [...inRoot.keys()].some((p) => re.test(p));
  const read = async (path: string | undefined) => (path && has(path) && inRoot.get(path)! <= MAX_FILE ? repo.read(prefix + path) : "");
  const config = (name: string) => [...inRoot.keys()].find((p) => new RegExp(`^${name}\\.config\\.(js|mjs|cjs|ts|mts|cts)$`).test(p));

  const lockAt = (file: string) => has(file) || repo.files.some((f) => f.path === file);
  const packageManager: PackageManager | null = lockAt("pnpm-lock.yaml") ? "pnpm" : lockAt("yarn.lock") ? "yarn" : lockAt("bun.lock") || lockAt("bun.lockb") ? "bun" : lockAt("package-lock.json") || has("package.json") ? "npm" : null;

  const warnings: string[] = [];
  const envNames = await envExample(read, inRoot);
  if (envNames.length) warnings.push(`This app may need settings that aren't in the repository: ${envNames.slice(0, 12).join(", ")}${envNames.length > 12 ? "…" : ""}. A technical admin adds them in Cloudflare; never use live customer keys in a demo.`);
  if (repo.truncated) warnings.push("The repository is very large, so not every file could be checked.");
  const folders = appFolders(repo.files, rootDir);
  const answer = (framework: string, kind: HostingKind | null, buildCommand: string, outputDir: string, reason: string | null = null): Detection =>
    ({ framework, packageManager, kind, buildCommand, outputDir, reason, warnings, envNames, folders: kind ? [] : folders });

  if (rootDir && !inRoot.size) return answer("Unknown", null, "", "", `The folder "${rootDir}" is not in this branch.`);

  const raw = await read("package.json");
  if (!raw) {
    if (has("index.html")) return answer("Static site", "STATIC", "", "");
    const language = has("requirements.txt") || has("pyproject.toml") || has("manage.py") ? "Python" : has("composer.json") || some(/^[^/]+\.php$/) ? "PHP" : has("Gemfile") ? "Ruby" : has("go.mod") ? "Go" : has("pubspec.yaml") ? "Flutter" : some(/\.(csproj|sln)$/) ? ".NET" : null;
    if (language) return answer(language, null, "", "", `This is a ${language} app, which Cloudflare can't host this way. ${MANUAL}`);
    return answer("Unknown", null, "", "", folders.length ? "No website in the main folder. Choose the folder that holds it." : `No website was found: there is no package.json or index.html. ${MANUAL}`);
  }

  let pkg: { scripts?: Record<string, unknown>; dependencies?: object; devDependencies?: object; workspaces?: unknown };
  try { pkg = JSON.parse(raw); if (!pkg || typeof pkg !== "object") throw 0; } catch { return answer("Unknown", null, "", "", "The package.json in this repository can't be read. A developer needs to fix it."); }
  const deps = new Set([...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})]);
  const dep = (...names: string[]) => names.some((n) => deps.has(n));
  const build = typeof pkg.scripts?.build === "string" ? `${packageManager === "yarn" ? "yarn" : `${packageManager ?? "npm"} run`} build` : "";
  const noBuild = (name: string) => answer(name, null, "", "", `The package.json has no "build" script, so there is nothing to deploy. A developer needs to add one.`);

  const wranglerFiles = ["wrangler.jsonc", "wrangler.json", "wrangler.toml"].filter(has), wranglerPath = wranglerFiles.at(0);
  const wrangler = strip(await read(wranglerPath), wranglerPath?.endsWith(".toml") ? "toml" : "js");
  /** Vite and Astro may write somewhere else than dist, but only a folder inside the app can be published. */
  const viteLike = (name: string, text: string) => {
    const out = cleanFolder(/\boutDir\s*:\s*["'`]([^"'`]+)["'`]/.exec(text)?.[1] ?? "dist");
    return out ? answer(name, "STATIC", build, out) : answer(name, null, build, "", `This project writes the finished website outside its own folder. A developer needs to change "outDir" first. ${MANUAL}`);
  };
  /** A server-rendered app deploys only when its own repository is already set up for Cloudflare Workers. */
  const server = (name: string, why: string[]): Detection => {
    const because = why.length ? ` It uses ${why.join(", ")}.` : "";
    if (!wranglerPath) return answer(name, null, build, "", `This ${name} app needs a server.${because} Its repository isn't set up for Cloudflare Workers yet, and Gameplan never changes a repository. A developer can add the adapter${name === "Next.js" ? " (OpenNext or vinext)" : ""}, or you can add the demo with its own link.`);
    if (wranglerFiles.length > 1 || !wrangler.trim()) return answer(name, null, build, "", `Its wrangler settings can't be checked: there must be exactly one wrangler file, and it can't be empty or very large. A developer needs to fix that.`);
    const bound = bindings(wrangler);
    if (bound.length) return answer(name, null, build, "", `Its wrangler file connects to ${bound.join(", ")}. A demo must not reach existing data or addresses, so it has to be set up by hand.`);
    if (name === "Next.js" && !dep("@opennextjs/cloudflare", "vinext", "@vinext/cloudflare")) return answer(name, null, build, "", `This Next.js app needs a server.${because} It has a wrangler file but no Cloudflare adapter (OpenNext or vinext). A developer needs to add one.`);
    const command = dep("@opennextjs/cloudflare") ? `${exec(packageManager)} opennextjs-cloudflare build` : build;
    if (!command) return noBuild(name);
    return answer(name, "WORKER", command, "");
  };

  if (dep("next")) {
    const text = strip(await read(config("next")), "js");
    const why = [
      some(/(^|\/)app\/(.*\/)?route\.(js|ts|jsx|tsx)$/) || some(/^(src\/)?pages\/api\//) ? "API routes" : "",
      some(/^(src\/)?(middleware|proxy)\.(js|ts)$/) ? "middleware" : "",
      dep("next-auth", "better-auth", "@clerk/nextjs", "@auth/core", "iron-session") ? "sign-in" : "",
      dep("@prisma/client", "pg", "mysql2", "mongodb", "mongoose", "drizzle-orm", "better-sqlite3", "@neondatabase/serverless") ? "a database" : "",
    ].filter(Boolean);
    if (!/\boutput\s*:\s*["'`]export["'`]/.test(text)) return server("Next.js", why);
    if (why.some((w) => w !== "a database" && w !== "sign-in")) warnings.push(`It is set to a static export but also uses ${why.join(", ")}, which a static site can't run. The build may fail.`);
    return build ? answer("Next.js (static)", "STATIC", build, /\bdistDir\s*:\s*["'`]([\w./-]+)["'`]/.exec(text)?.[1] ?? "out") : noBuild("Next.js");
  }
  if (dep("astro")) {
    const text = strip(await read(config("astro")), "js");
    if (/\boutput\s*:\s*["'`](server|hybrid)["'`]/.test(text) || /\badapter\s*:/.test(text)) return server("Astro", []);
    return build ? viteLike("Astro", text) : noBuild("Astro");
  }
  if (dep("@sveltejs/kit")) return dep("@sveltejs/adapter-static") ? (build ? answer("SvelteKit (static)", "STATIC", build, "build") : noBuild("SvelteKit")) : server("SvelteKit", []);
  if (dep("nuxt")) return /\bnuxt generate\b/.test(String(pkg.scripts?.build)) ? answer("Nuxt (static)", "STATIC", build, "dist") : server("Nuxt", []);
  if (dep("@remix-run/react", "@react-router/node", "@react-router/serve")) return server("React Router", []);
  const simple: [string, string[], string][] = [["Docusaurus", ["@docusaurus/core"], "build"], ["Gatsby", ["gatsby"], "public"], ["VitePress", ["vitepress"], ".vitepress/dist"], ["Eleventy", ["@11ty/eleventy"], "_site"], ["Create React App", ["react-scripts"], "build"], ["Vue CLI", ["@vue/cli-service"], "dist"]];
  for (const [name, names, out] of simple) if (dep(...names)) return build ? answer(name, "STATIC", build, out) : noBuild(name);
  if (dep("express", "fastify", "koa", "@nestjs/core", "hono", "socket.io") && !dep("vite")) return wranglerPath && dep("hono") ? server("Hono", []) : answer("Node server", null, "", "", `This is a Node.js server, which Cloudflare can't host this way. ${MANUAL}`);
  if (dep("vite")) {
    const text = strip(await read(config("vite")), "js");
    if (/@cloudflare\/vite-plugin/.test(text)) return server("Vite", []);
    if (dep("express", "fastify", "koa", "@nestjs/core", "socket.io")) warnings.push("The repository also holds a Node.js server. Only the website part is deployed, so features that call that server won't work.");
    const name = dep("react") ? "React (Vite)" : dep("vue") ? "Vue (Vite)" : dep("svelte") ? "Svelte (Vite)" : "Vite";
    return build ? viteLike(name, text) : noBuild(name);
  }
  if (has("index.html") && !build) return answer("Static site", "STATIC", "", "");
  if (folders.length) return answer("Unknown", null, "", "", "This repository holds more than one app. Choose the folder of the one to deploy.");
  return answer("Unknown", null, build, "", `The kind of website couldn't be recognised. A technical admin can enter the build settings. ${MANUAL}`);
}

const exec = (pm: PackageManager | null) => (pm === "pnpm" ? "pnpm exec" : pm === "yarn" ? "yarn" : pm === "bun" ? "bunx" : "npx");

/** Drops comments, so a commented-out setting isn't taken as real. */
const strip = (text: string, kind: "js" | "toml") => (kind === "toml" ? text.replace(/^\s*#.*$/gm, "") : text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'])\/\/.*$/gm, "$1"));

/** What a wrangler file would tie the demo to: existing data stores, other Workers, or addresses. */
function bindings(text: string) {
  const found: [string, RegExp][] = [
    ["a D1 database", /\bd1_databases\b/], ["KV storage", /\bkv_namespaces\b/], ["R2 storage", /\br2_buckets\b/], ["a database (Hyperdrive)", /\bhyperdrive\b/], ["queues", /\bqueues\b/],
    ["a web address", /["']?\b(routes?|custom_domain)\b["']?\s*(?:[:=]|\]\])/], ["secrets", /\bsecrets_store_secrets\b/], ["a vector index", /\bvectorize\b/], ["a private network", /\bvpc_services\b/], ["dispatch namespaces", /\bdispatch_namespaces\b/],
  ];
  const own = /["']?\bname["']?\s*[:=]\s*["']([^"']+)["']/.exec(text)?.[1];
  const others = [...text.matchAll(/["']?\b(?:service|script_name)["']?\s*[:=]\s*["']([^"']+)["']/g)].some((m) => m[1] !== own); // a link to itself is normal for OpenNext
  return [...found.filter(([, re]) => re.test(text)).map(([name]) => name), ...(others ? ["another Worker"] : [])];
}

async function envExample(read: (p: string) => Promise<string>, files: Map<string, number>) {
  const path = [".env.example", ".env.sample", ".env.template", ".env.local.example", "env.example"].find((p) => files.has(p));
  const names = [...((path ? await read(path) : "")).matchAll(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]{1,80})\s*=/gm)].map((m) => m[1]);
  return [...new Set(names)].filter((n) => n !== "NODE_ENV" && n !== "PORT").slice(0, 60);
}

const appFolders = (files: { path: string }[], rootDir: string) =>
  [...new Set(files.map((f) => f.path).filter((p) => /\/(package\.json|index\.html)$/.test(p) && !/(^|\/)(node_modules|dist|build|public|test|tests|docs|\.[^/]+)\//.test(p)).map((p) => p.slice(0, p.lastIndexOf("/"))))]
    .filter((p) => p !== rootDir && p.split("/").length <= 3).sort((a, b) => a.length - b.length || a.localeCompare(b)).slice(0, 20);
