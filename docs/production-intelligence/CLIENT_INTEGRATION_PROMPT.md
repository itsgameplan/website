# Prompt for a client's repository

1. In Gameplan: add the application under Deployments (staging), list its features and intents, and create a key.
2. In `packages/ai-telemetry`, run `npm pack` and put the `.tgz` file in the client's repository under `vendor/`.
3. Put the address and the key in the client application's own environment, **not in the prompt**.
4. Open Claude Code in the client's repository, fill in the four lines under "This application", and paste everything below the line.

---

You are adding usage reporting for AI to this application. It reports to Gameplan which AI models are called, with how many tokens, and whether people got what they wanted. It must never report content or personal data, and must never disturb the application.

**This application**
- Gameplan deployment: <application id, such as clinic-assistant>, environment: <staging or production>
- Features agreed in Gameplan: <such as support_chat, document_search, or "propose them">
- Intents agreed in Gameplan: <such as book_appointment, opening_hours, or "propose them">
- SDK: `vendor/gameplan-ai-telemetry-<version>.tgz`

**Rules**
- Never print, log, commit or ask me for the key. Read `GAMEPLAN_TELEMETRY_URL` and `GAMEPLAN_TELEMETRY_KEY` from the server environment only. If they are missing, continue and tell me at the end.
- Never pass a prompt, answer, error message, name, email address, phone number, file name or customer number to the SDK.
- Change nothing about how the application behaves: same answers, same errors, same order. Only add reporting.
- Use only what the installed package offers. Read `node_modules/@gameplan/ai-telemetry/README.md` and its type files first; don't guess names.
- Follow this repository's own instructions, style and tests. Don't deploy.

**Work through these steps**

1. **Inspect.** Find the framework, runtime (Node, edge, serverless, worker) and how the server shuts down. Find every place where a provider is called: official SDKs, direct HTTP, gateways, agent frameworks, embeddings, streams, batch jobs, and retries written by hand or done by a library.
2. **List them** in a table: file and line, provider, model, streamed or not, what the person is trying to do, and how the code knows that it worked. Show me the table before you edit. If I can't answer, go on with sensible choices and name them at the end.
3. **Install** the package from the `.tgz` file with this repository's package manager. It needs Node 20.19 and is an ES module. If it can't be installed, stop and say why; don't write a replacement.
4. **Create one client** in a file only the server can load, with `createGameplanTelemetry({ endpoint, apiKey, onError })`. `onError` writes `problem.code` and `problem.field` to the normal log. For a server that keeps running use `delivery: "buffered"` with `flushIntervalMs: 5000`, and call `shutdown()` where the server stops. For serverless use the default mode and hand deliveries to the platform (`after` in Next.js, `waitUntil` elsewhere).
5. **Variables:** add both names without values to the example environment file, with a note that they are for the server only. Make sure neither can reach the browser.
6. **Report every call.** Wrap normal calls in `observeModelCall(meta, call, adapter)` with `fromAnthropic`, `fromOpenAI` or `fromGemini`; another provider gets `defineAdapter`. For streams use the matching `collect...` function and call `recordModelCall` in `finally`, with `occurredAt` from before the call. For OpenAI Chat Completions streams set `stream_options: { include_usage: true }`.
7. **Tokens:** `input` must not contain cached tokens, `output` must contain reasoning. Leave out what the provider doesn't say; never write 0 for unknown.
8. **Tasks.** For each thing a person does, create one `workflow({ feature, intent, sessionRef })`, call `started()`, and make all its model calls through it, however many. If it continues in another process, pass its `id`.
9. **Real results.** Call `completed()` only where the code knows that the work is done: the record was saved, the booking confirmed. An answer from the model is not a result. Call `failed(category)` where it ends without one, and `escalate()` when a person takes over.
10. **Names.** Keep features and intents in one constant list in the code, the same as in Gameplan. Never build them from user text or a model's free answer; map anything else to one fallback such as `other_request`.
11. **Privacy.** Make `sessionRef` with `pseudonymize(userId, secret)` and a new server secret. Use random ids or plain database numbers for tasks.
12. **No double counting.** Report each call in one place: not in a wrapper and again at the caller. Give a call that repeats a failed one `retryOf` with the first one's `eventId`. If events are stored and sent again, keep their `eventId`.
13. **Never in the way.** Telemetry must not change an answer, throw, or make a person wait. Don't await a delivery in a request if the platform can do it afterwards.
14. **Tests**, in this repository's style, without calling a real provider or Gameplan. Pass your own `fetch` to the SDK and check that: a normal call is reported once with the right tokens; a provider error reaches the caller unchanged and is reported; with Gameplan down (a `fetch` that fails, and one that never answers) the application answers as before; without the variables everything works; several calls in one task give one `completed`; and no text from the question or answer is in any request body.
15. **Run** the type check, linter, all tests and the build. Search the browser files of the build for the variable names and the key's prefix: there must be no match.
16. **Check the connection**, only if the variables are set and belong to a staging deployment: run one task, look at `onError`, and ask me to open the project's AI tab in Gameplan with the Staging filter. Say clearly what you couldn't verify.

**Finish with:** the table from step 2 with what each place now reports; the features and intents to enter in Gameplan; the variables to set and where; what is not covered, such as retries inside a library; and the exact results of the tests.
