import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { dunes, giza, light, lightPick, ribbon, voidGlow } from "@/lib/admin-scenes";
import { asBackground, asTheme, BACKGROUND_KEY, BACKGROUNDS, THEME_KEY, THEME_SCRIPT, THEMES } from "@/lib/admin-theme";

const css = (file: string) => readFileSync(`app/admin/${file}`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const themes = css("themes.css");
const block = (id: string) => themes.match(new RegExp(`\\[data-gx-theme="${id}"\\] \\{([^}]*)\\}`))?.[1] ?? "";
const names = (text: string, pattern: RegExp) => new Set([...text.matchAll(pattern)].map((m) => m[1]));

test("every theme has its colours, and every colour used is defined", () => {
  const defined = names(block("default"), /(--c-[a-z-]+):/g);
  for (const { id } of THEMES) assert.ok(block(id).includes("--c-accent:"), `${id} has no colours`);
  for (const file of readdirSync("app/admin").filter((f) => f.endsWith(".css")))
    for (const name of names(css(file), /var\((--c-[a-z-]+)\)/g)) assert.ok(defined.has(name), `${file} uses ${name}, which the default theme does not define`);
});

test("the before-paint script applies a saved theme and background and ignores anything else", () => {
  const run = (saved: string | null, key = THEME_KEY) => {
    let value: string | undefined;
    vm.runInNewContext(THEME_SCRIPT, { localStorage: { getItem: (k: string) => (k === key ? saved : null) }, document: { documentElement: { setAttribute: (name: string, v: string) => { assert.equal(name, `data-${key}`); value = v; } } } });
    return value;
  };
  for (const { id } of THEMES) assert.equal(run(id), id);
  for (const { id } of BACKGROUNDS) assert.equal(run(id, BACKGROUND_KEY), id);
  assert.equal(run("ocean", BACKGROUND_KEY), undefined);
  assert.equal(asBackground("nope"), "neon");
  assert.equal(run(null), undefined);
  assert.equal(run("x\" onload"), undefined);
  assert.equal(asTheme("nope"), "default");
});

test("every random scene is drawable, on a phone and on a wide screen, and the random parts do vary", () => {
  let seed = 11;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const targets = new Set<number>(), glows = new Set<boolean>();
  let last: number | null = null;
  for (let i = 0; i < 300; i++) for (const w of [415, 1600]) {
    const r = ribbon(w, rnd), d = dunes(w, rnd), pick: ReturnType<typeof lightPick> = lightPick(last, rnd), ray = light(w, pick);
    assert.ok(r.pieces.length >= 1 && d.length === 5 && ray.wedges.length === 7);
    assert.notEqual(pick.target, last, "the light moves to another pyramid every time");
    assert.ok(!/NaN|Infinity|undefined/.test(JSON.stringify([r, d])) && !/NaN|null/.test(JSON.stringify(ray)));
    targets.add(last = pick.target); glows.add(voidGlow(rnd) !== null);
  }
  assert.deepEqual([...targets].sort(), [0, 1, 2]);
  assert.deepEqual(giza(1600), giza(1600), "the pyramids and stars never move");
  assert.equal(glows.size, 2);
});
