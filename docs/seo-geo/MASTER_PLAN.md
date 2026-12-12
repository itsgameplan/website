# SEO & GEO master plan

Site: https://www.itsgameplan.com · Branch: `seo-geo-optimization` · Started 2026-12-12

Goal: make the public site technically sound for search engines and AI answer engines, then build the
commercial content, authority and monitoring on top. Scores come from `SCORING_RUBRIC.md`; an internal
score is a readiness measure, not a promise of rankings or citations.

## Waves

| Wave | Scope | Status |
|---|---|---|
| 0 | Discovery, baseline, critical crawl and rendering fixes | COMPLETED (in branch, not deployed) |
| 1 | Metadata system, hreflang, structured data, semantics, performance | Core COMPLETED; performance measurement and font/image work READY |
| 2 | Service pages, portfolio and case studies, content management | BLOCKED on business approval of the service list and claims (see `EXTERNAL_DEPENDENCIES.md`) |
| 3 | AI crawler policy, entity profile, answer-ready content, insights, authority plan | Crawler policy, entity source and llms.txt COMPLETED; content parts depend on Wave 2 |
| 4 | Admin SEO/GEO module, site crawler, integrations, GEO benchmark, scheduling | BACKLOG |

## How to resume

1. Read `TASK_REGISTRY.md` (what is done, with evidence) and `EXTERNAL_DEPENDENCIES.md` (what needs a person).
2. Code lives in `lib/seo/` (site facts, metadata, structured data, crawler policy, redirects, sitemap) and `i18n/seo.ts` (titles and descriptions).
3. Verify with `npm test`, `npx tsc --noEmit`, `npx eslint`, `npm run build`, then the served-HTML checks in `TEST_RESULTS.md`.

## Rules carried through every wave

- Only verified facts go into metadata, structured data and copy. Unverified claims wait in `EXTERNAL_DEPENDENCIES.md`.
- Brand, design, animation, both languages and RTL stay as they are.
- No production deployment, external submission or paid service without explicit approval.
