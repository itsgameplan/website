# Privacy checklist

Go through this before an application reports from production.

- [ ] The key is in the host's secret store, not in the repository and not in a variable the browser can read.
- [ ] Staging and production have their own keys.
- [ ] The SDK is imported on the server only. After a build, searching the browser files for `gplan_` and for `GAMEPLAN_TELEMETRY` finds nothing.
- [ ] No prompt, answer, file name or error message is passed to the SDK. It has no field for them, and the adapters copy only counts, ids and endings.
- [ ] `sessionRef` comes from `pseudonymize(userId, secret)`, with a secret that only this application knows. Never a name, email address or phone number.
- [ ] `workflowId` and `interactionId` are random or plain database numbers, not a patient number, case name or the like.
- [ ] `feature` and `intent` come from a fixed list in the code, never from user text or from a model's free answer.
- [ ] Intents don't reveal something sensitive about one person. Prefer `appointment` to a diagnosis.
- [ ] The client's privacy notice covers usage statistics, if their lawyer says it must.
- [ ] Retention in Gameplan suits the contract: project, AI, Categories and storage.

What Gameplan stores and for how long: [PRIVACY_AND_RETENTION](PRIVACY_AND_RETENTION.md).
