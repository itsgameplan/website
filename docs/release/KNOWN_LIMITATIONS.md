# Known limitations

**Not proven**
- Real GitHub, Cloudflare, Gmail, Claude, storage and client applications.
- Quality of the AI. With the rule-based stand-in, automatic tasks were right in 24 of 27 cases (88.9%), below the 95% we require.
- Speed against Neon; screen readers; signal handling of the worker on Linux; thousands of tasks in one project.

**Open**
- Prisma's command line tool contains `effect` with a high advisory (GP-QA-018). The app does not import it.
- One test file once did not start (GP-QA-010); not seen in three recorded full runs since.
- Unfinished from Wave 7B: redesign of plan review, settings, intelligence and portal; duplicated code and large files; independent review; script policy (CSP).
- No message when worker or site is down.

**By design**
- A revoked session can last 5 minutes.
- Sign-in limits are counted per server, so two web servers allow twice as many tries.
- Project pages load all tasks; documents stop at 500 per project; Gmail import at 2,000 messages.
- Archived projects accept no telemetry until restored.
- Collected money is one running total with a history, not separate payments matched to instalments.
- Notifications appear only inside the admin.
