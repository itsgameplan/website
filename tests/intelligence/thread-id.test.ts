import { strict as assert } from "node:assert";
import { test } from "node:test";
import { gmailThreadId } from "@/lib/intelligence/thread-id";

/** Pasting a Gmail thread: the API ID, the code from Gmail's address bar, or the whole address all work. */
test("Gmail web codes and addresses turn into the API thread ID", () => {
  const api = BigInt("1883916488679749992").toString(16);
  assert.equal(gmailThreadId("FMfcgzQjhKcJKbXDjqDcXLbhvqRQQNWN"), api);
  assert.equal(gmailThreadId("  https://mail.google.com/mail/u/0/#inbox/FMfcgzQjhKcJKbXDjqDcXLbhvqRQQNWN "), api);
  assert.equal(gmailThreadId("https://mail.google.com/mail/u/1/#label/Clients/FMfcgzQjhKcJKbXDjqDcXLbhvqRQQNWN?compose=new"), api);
  assert.equal(gmailThreadId("18C2F4A9B7D3E1F0"), "18c2f4a9b7d3e1f0");
  assert.equal(gmailThreadId("https://mail.google.com/mail/u/0/#inbox/18c2f4a9b7d3e1f0"), "18c2f4a9b7d3e1f0");
});

test("anything else is refused", () => {
  for (const bad of ["", "hello", "FMfcgz", "https://mail.google.com/mail/u/0/#inbox", "QQQQQQQQQQQQQQQQQQQQ", "not a thread id at all"]) assert.equal(gmailThreadId(bad), null, bad);
});
