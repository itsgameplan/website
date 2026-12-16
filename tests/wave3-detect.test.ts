import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { signInAs } from "./helpers/wave2";
import { installWave3, pkg, STATIC, type World } from "./helpers/wave3";
import { cleanFolder } from "@/lib/hosting/detect";

/** Wave 3: what a repository is, worked out by reading it through the real route and GitHub client. */
let w: World;
before(async () => { w = await installWave3(); });
after(async () => { signInAs(null); await w.close(); });
let n = 0;
const look = async (files: Record<string, string>, folder = "") => {
  const r = await w.repo(`d${++n}`, files), res = await w.inspect(w.who.sally, { id: String(r.id), folder });
  return { repo: r, status: res.status, error: res.body.error as string, ...res.body.detection };
};
const build = { scripts: { build: "x" } };

test("05 static projects are recognised", async () => {
  const cases: [string, Record<string, string>, string, [string, string, string]][] = [
    ["plain HTML", STATIC, "", ["Static site", "", ""]],
    ["Vite + React", { "package.json": pkg({ ...build, devDependencies: { vite: "7", react: "19" } }), "package-lock.json": "{}", "index.html": "" }, "", ["React (Vite)", "npm run build", "dist"]],
    ["Vite with another folder", { "package.json": pkg({ ...build, devDependencies: { vite: "7" } }), "pnpm-lock.yaml": "", "vite.config.ts": "export default { build: { outDir: './site' } }" }, "", ["Vite", "pnpm run build", "site"]],
    ["Astro", { "package.json": pkg({ ...build, dependencies: { astro: "5" } }), "yarn.lock": "", "astro.config.mjs": "export default { /* adapter: x */ }" }, "", ["Astro", "yarn build", "dist"]],
    ["Next static export", { "package.json": pkg({ ...build, dependencies: { next: "16" } }), "next.config.mjs": "export default { output: 'export' }" }, "", ["Next.js (static)", "npm run build", "out"]],
    ["Create React App", { "package.json": pkg({ ...build, dependencies: { "react-scripts": "5" } }), "bun.lock": "" }, "", ["Create React App", "bun run build", "build"]],
    ["a folder of a monorepo", { "package.json": pkg({ workspaces: ["apps/*"] }), "pnpm-lock.yaml": "", "apps/web/package.json": pkg({ ...build, dependencies: { vite: "7", vue: "3" } }), "apps/api/package.json": pkg({ dependencies: { express: "5" } }) }, "apps/web", ["Vue (Vite)", "pnpm run build", "dist"]],
  ];
  for (const [what, files, folder, expected] of cases) {
    const d = await look(files, folder);
    assert.equal(d.kind, "STATIC", `${what}: ${d.reason}`);
    assert.deepEqual([d.framework, d.buildCommand, d.outputDir], expected, what);
    const id = await w.demo(d.repo, { rootDir: folder }), h = await w.hosting(id);
    await w.work();
    assert.deepEqual(w.fake.pages.get(String(h.resource_name))!.build_config, { build_command: expected[1], destination_dir: expected[2], root_dir: folder }, `${what}: Cloudflare gets the same settings`);
  }
  // the main folder of the monorepo says where the apps are
  const main = await look(cases.at(-1)![1]);
  assert.equal(main.kind, null); assert.deepEqual(main.folders, ["apps/api", "apps/web"]);
});

test("05b an output folder outside the app's folder is never turned into a wrong one inside it", async () => {
  for (const outDir of ["../dist", "../../public"]) {
    const d = await look({ "package.json": pkg({ ...build, devDependencies: { vite: "7" } }), "vite.config.ts": `export default { build: { outDir: "${outDir}" } }` });
    assert.ok(d.kind === null || d.outputDir === outDir, `${outDir} became ${d.outputDir}`);
  }
});

const NEXT = { dependencies: { next: "16", "better-auth": "1" }, ...build }, ADAPTED = { ...NEXT, devDependencies: { "@opennextjs/cloudflare": "1" } };
test("06 a Next.js app that needs a server is told apart, and is hosted only when its repository is ready for it", async () => {
  const bare = await look({ "package.json": pkg(NEXT), "app/api/x/route.ts": "", "proxy.ts": "" });
  assert.equal(bare.kind, null);
  assert.match(bare.reason, /needs a server.*API routes, middleware, sign-in/);
  const refused = await w.post(w.who.sally, { repositoryId: bare.repo.id });
  assert.deepEqual([refused.status, refused.body.error], [409, bare.reason], "and it can't be created either");

  const ready = await look({ "package.json": pkg(ADAPTED), "wrangler.jsonc": `{ "name": "x" /* "d1_databases" */ }` });
  assert.deepEqual([ready.kind, ready.buildCommand], ["WORKER", "npx opennextjs-cloudflare build"]);
  const id = await w.live(ready.repo), h = await w.hosting(id);
  assert.equal(await w.url(id), `https://${h.resource_name}.gpdemos.workers.dev/`);
  assert.equal(w.fake.pages.has(String(h.resource_name)), false);
  assert.deepEqual([...w.fake.connections.values()].map((c) => c.repo_id), [String(ready.repo.id)]);

  const token = process.env.CLOUDFLARE_DEMO_BUILDS_TOKEN;
  delete process.env.CLOUDFLARE_DEMO_BUILDS_TOKEN;
  const off = await w.inspect(w.who.sally, { id: String(ready.repo.id) });
  process.env.CLOUDFLARE_DEMO_BUILDS_TOKEN = token;
  assert.equal(off.body.detection.kind, null); assert.match(off.body.detection.reason, /not set up in Settings/);
});

test("07 an unsupported repository gets a clear explanation and makes nothing", async () => {
  const worker = (file: string, text: string) => ({ "package.json": pkg(ADAPTED), [file]: text });
  const cases: [string, Record<string, string>, RegExp][] = [
    ["Python", { "requirements.txt": "flask" }, /Python app/], ["Node server", { "package.json": pkg({ dependencies: { express: "5" }, ...build }) }, /Node\.js server/],
    ["no build script", { "package.json": pkg({ dependencies: { vite: "7" } }) }, /no "build" script/], ["only a text file", { "README.md": "hi" }, /No website was found/], ["broken package.json", { "package.json": "{oops" }, /can't be read/],
    ["D1", worker("wrangler.jsonc", `{ "d1_databases": [{ "database_id": "live" }] }`), /D1 database/],
    ["routes", worker("wrangler.json", `{ "routes": [{ "pattern": "shop.example.com/*" }] }`), /web address/],
    ["route in TOML", worker("wrangler.toml", `route = "shop.example.com/*"`), /web address/],
  ];
  const before = await w.count(`SELECT count(*) FROM demo`);
  for (const [what, files, reason] of cases) {
    const d = await look(files);
    assert.equal(d.kind, null, what); assert.match(d.reason, reason, what);
    assert.equal((await w.post(w.who.sally, { repositoryId: d.repo.id })).status, 409, what);
  }
  const empty = await look({});
  assert.deepEqual([empty.status, empty.error], [409, "This repository is empty."]);
  assert.equal(await w.count(`SELECT count(*) FROM demo`), before);
});

test("07b a wrangler.toml with a [[routes]] table would take over a live address, so it is refused", async () => {
  const d = await look({ "package.json": pkg(ADAPTED), "wrangler.toml": `name = "shop"\n[[routes]]\npattern = "shop.example.com/*"\nzone_name = "example.com"\n` });
  assert.equal(d.kind, null, "it would be deployed to shop.example.com");
});

test("07c a wrangler file bound to another existing Worker is refused", async () => {
  const d = await look({ "package.json": pkg(ADAPTED), "wrangler.jsonc": `{ "services": [{ "binding": "API", "service": "live-api" }] }` });
  assert.equal(d.kind, null, "the demo could call live-api");
});

test("folders and commands from people stay inside the repository and on one line", async () => {
  for (const [raw, clean] of [["", ""], [null, ""], [".", ""], ["/apps/web/", "apps/web"], ["./site", "site"], ["@scope/app", "@scope/app"]] as const) assert.equal(cleanFolder(raw), clean);
  for (const bad of ["..", "../x", "a/../b", "a/./b", "a//b", "a\nb", "a b", "a;b", "$(id)", "a\\b", "a\0b", "x".repeat(201), 5, {}]) assert.equal(cleanFolder(bad), null, JSON.stringify(bad));
  const r = await w.repo("safe", { "package.json": pkg({}), "README.md": "" });
  const tries: Record<string, unknown>[] = [{ rootDir: "../x" }, { buildCommand: "npm run build\nrm -rf /" }, { buildCommand: "a\rb" }, { buildCommand: "x", outputDir: "../../etc" }, { buildCommand: "x", outputDir: "a\nb" }];
  for (const bad of tries) assert.equal((await w.post(w.who.boss, { repositoryId: r.id, ...bad })).status, 400, JSON.stringify(bad));
  // an admin's own settings make an unrecognised repository possible
  const id = await w.demo(r, { buildCommand: "npm run site", outputDir: "/public/" }, w.who.boss);
  assert.deepEqual([(await w.hosting(id)).build_command, (await w.hosting(id)).output_dir], ["npm run site", "public"]);
  assert.equal((await w.configure(id, { buildCommand: "a\nb" })).status, 400);
  assert.equal((await w.configure(id, { rootDir: "../.." })).status, 400);
});
