# Defensive security, Wave 7B

A targeted source review with local tests. Wave 7A had classified the access checks of all 90 API routes; that was not repeated.

| Area | Result |
| --- | --- |
| Framing and content type | **Fixed, GP-QA-011.** Admin, portal and API had no protective headers. They now have `frame-ancestors 'self'`, `nosniff`, a referrer policy and HSTS. Public pages are unchanged |
| Writes from other sites | **Fixed, GP-QA-009.** Without `Origin`, a request the browser marks as coming from another site is refused |
| Dependencies | **Fixed, GP-QA-014.** `cross-spawn` 7.0.6 → 7.1.2 (critical advisory, Windows commands only) |
| `effect` inside the Prisma command line | **Open.** High advisory. The only offered fix is going back to Prisma 6. It is in the command line tool, not in code the app imports |
| Sign-in | Sign-up closed, 10 characters minimum, rate limited, sessions of 7 days |
| Revoked session | Can last up to 5 minutes (signed cookie copy, documented choice) |
| Output | No user text is written as raw HTML in admin or API |

Not done: a full script policy (CSP `script-src`), which needs nonces and testing on every page; a fresh review of signed storage links, demo guests and document handling beyond Wave 7A; sign-in limits are still per server instance.

Tests: `tests/wave7b.test.ts`, plus the existing permission tests.
