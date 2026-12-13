import { strict as assert } from "node:assert";
import { test } from "node:test";
import { autoHue, folderHue, parseHue } from "@/lib/folder-color";

/** Folder colours: an automatic hue per folder, or the one somebody chose. */

test("every folder gets its own automatic colour, far from its neighbours", () => {
  const hues = Array.from({ length: 12 }, (_, i) => autoHue(i + 1));
  for (const h of hues) assert.ok(Number.isInteger(h) && h >= 0 && h <= 359, `hue ${h}`);
  assert.equal(new Set(hues).size, hues.length, "the first dozen folders all differ");
  const gap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
  for (let i = 1; i < hues.length; i++) assert.ok(gap(hues[i], hues[i - 1]) > 90, "folders made one after another are easy to tell apart");
  assert.equal(autoHue(7), autoHue(7), "and it is stable");
});

test("a chosen colour wins over the automatic one", () => {
  assert.equal(folderHue(3, 200), 200);
  assert.equal(folderHue(3, 0), 0, "red (hue 0) is a real choice");
  assert.equal(folderHue(3, null), autoHue(3));
  assert.equal(folderHue(3, undefined), autoHue(3));
});

test("a hue is a whole number from 0 to 359; null or empty means automatic", () => {
  assert.equal(parseHue(0), 0);
  assert.equal(parseHue(359), 359);
  assert.equal(parseHue("210"), 210);
  assert.equal(parseHue(null), null);
  assert.equal(parseHue(""), null);
  for (const bad of [360, -1, 12.5, "abc", "1e2", "-5", {}, [], true, NaN]) assert.throws(() => parseHue(bad), RangeError, String(bad));
});
