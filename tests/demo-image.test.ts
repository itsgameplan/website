import { strict as assert } from "node:assert";
import { test } from "node:test";

/** Cover image checks for demos (type and size), before anything is stored. */
const file = (type: string, bytes: number, name = "cover") => new File([new Uint8Array(bytes)], name, { type });
const status = (e: unknown) => (e as { status?: number }).status;

test("accepts the supported image types and maps them to a file extension", async () => {
  const { imageExtension } = await import("@/lib/demos");
  assert.equal(imageExtension(file("image/png", 10)), "png");
  assert.equal(imageExtension(file("image/jpeg", 10)), "jpg");
  assert.equal(imageExtension(file("image/webp", 10)), "webp");
  assert.equal(imageExtension(file("image/gif", 10)), "gif");
  assert.equal(imageExtension(file("image/avif", 10)), "avif");
});

test("no file, or an empty file input, means no image", async () => {
  const { imageExtension } = await import("@/lib/demos");
  assert.equal(imageExtension(null), null);
  assert.equal(imageExtension(file("application/octet-stream", 0)), null);
});

test("rejects other file types and files over 5 MB", async () => {
  const { imageExtension, MAX_IMAGE_BYTES } = await import("@/lib/demos");
  assert.throws(() => imageExtension(file("image/svg+xml", 10)), (e) => status(e) === 400);
  assert.throws(() => imageExtension(file("text/html", 10, "cover.png")), (e) => status(e) === 400, "the type decides, not the file name");
  assert.throws(() => imageExtension(file("image/png", MAX_IMAGE_BYTES + 1)), (e) => status(e) === 400);
  assert.equal(imageExtension(file("image/png", MAX_IMAGE_BYTES)), "png");
});
