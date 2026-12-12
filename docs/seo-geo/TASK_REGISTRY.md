# Task registry

Statuses: BACKLOG · READY · IN_PROGRESS · REVIEW · TESTING · BLOCKED · COMPLETED.
Evidence for COMPLETED rows is in `TEST_RESULTS.md` unless noted. "Agent" is the specialist role from the brief;
Waves 0–1 were executed by the orchestrator with two research subagents. X-numbers refer to `EXTERNAL_DEPENDENCIES.md`.

| ID | Wave | P | Agent | Task | Depends | Files | Acceptance | Status | Evidence / blocker |
|---|---|---|---|---|---|---|---|---|---|
| T-001 | 0 | P0 | Orchestrator | Repository and production discovery | | docs | baseline and route inventory written | COMPLETED | `BASELINE_AUDIT.md`, `ROUTE_INVENTORY.md` |
| T-002 | 0 | P0 | SEO-ARCHITECT | Legacy URL investigation | | `REDIRECT_MAP.md` | every candidate verified or rejected | COMPLETED | Wayback and search evidence |
| T-003 | 0 | P0 | FRONTEND | Counters show real numbers in HTML | | `built-section.tsx` | HTML has 7 / 6; animation intact | COMPLETED | served HTML, browser sample |
| T-004 | 0 | P0 | FRONTEND | All tab panels in HTML | | `advisory-page.tsx`, `venture-page.tsx`, `pages.css` | all panels present; one visible | COMPLETED | served HTML, click test |
| T-005 | 0 | P0 | SEO-ARCHITECT | robots.txt | T-014 | `lib/seo/crawlers.ts`, `app/robots.ts` | 200, valid, sitemap line | COMPLETED | unit test, served file |
| T-006 | 0 | P0 | SEO-ARCHITECT | XML sitemap with hreflang | | `lib/seo/sitemap.ts`, `app/sitemap.ts` | 10 URLs, alternates match pages | COMPLETED | unit test, served file |
| T-007 | 1 | P0 | SEO-ARCHITECT, LOCALIZATION | Central metadata: titles, descriptions, canonical, hreflang, OG, Twitter | | `lib/seo/metadata.ts`, `i18n/seo.ts`, pages | unique, localized, reciprocal | COMPLETED | unit tests, served HTML |
| T-008 | 1 | P1 | SCHEMA | JSON-LD graph | T-007 | `lib/seo/jsonld.tsx` | parses, ids resolve, matches copy, safe serialization | COMPLETED | unit tests; external validators in T-022 |
| T-009 | 0 | P1 | SECURITY | `X-Robots-Tag` on admin, client, API | | `next.config.ts`, `lib/seo/redirects.ts` | header there, absent on public pages | COMPLETED | curl |
| T-010 | 1 | P2 | FRONTEND | No-JS fallback | | `app/[lang]/layout.tsx` | sections visible with JS off | TESTING | style is served; not yet checked in a JS-disabled browser |
| T-011 | 1 | P2 | PERFORMANCE | Fonts out of CSS `@import` | | layout, `gameplan.css` | same fonts render | COMPLETED | computed font on h1 |
| T-012 | 0 | P2 | SEO-ARCHITECT | Unprefixed path redirects | T-002 | `lib/seo/redirects.ts` | single 308 hop | COMPLETED | curl, unit test |
| T-013 | 1 | P1 | SEO-ARCHITECT | Social image | | `public/og-image.png` | 1200×630, referenced absolutely | COMPLETED | file, meta tag |
| T-014 | 3 | P1 | GEO-ARCHITECT | Verify AI crawler tokens on vendor docs | | `DECISIONS.md` D-004 | each token sourced | COMPLETED | vendor docs, 2026-12-12 |
| T-015 | 3 | P2 | GEO-ARCHITECT | `/llms.txt` | T-007 | `app/llms.txt/route.ts` | 200, lists public pages | COMPLETED | served file |
| T-016 | 3 | P1 | GEO-ARCHITECT | Single company profile | | `lib/seo/site.ts`, `ENTITY_GRAPH.md` | one source for metadata, JSON-LD, llms.txt | COMPLETED | code |
| T-017 | all | P1 | QA | Unit tests: metadata, canonical, hreflang, sitemap, robots, redirects, JSON-LD | | `tests/seo/seo.test.ts` | pass | COMPLETED | 9 of 9 |
| T-020 | 1 | P2 | PERFORMANCE | Self-host fonts with `next/font`, subset Arabic | | CSS, layout | no layout shift, same look | READY | |
| T-021 | 1 | P2 | PERFORMANCE | Convert images to AVIF/WebP with responsive sizes | | `public/`, sections | smaller transfer, same look | READY | |
| T-022 | 1 | P1 | QA | Lighthouse (mobile and desktop, en and ar), Rich Results Test, schema validator | | `TEST_RESULTS.md` | numbers recorded | READY | |
| T-023 | 1 | P2 | FRONTEND | Accessibility pass: tab `aria-controls`, heading order on Verticals, focus states | | components | automated audit clean | READY | |
| T-024 | 1 | P3 | QA | Performance and SEO checks in CI | T-022 | CI config | fails on regression | BACKLOG | repository has no CI config |
| T-030 | 2 | P1 | CONTENT | Service page system and pages | X-01 | new routes | substantive approved copy, en and ar | BLOCKED | approved service list |
| T-031 | 2 | P1 | BACKEND | Portfolio and case-study content model, admin editing, draft/publish | X-03 | Prisma, admin | drafts private, published in sitemap | BLOCKED | relationships and outcomes |
| T-032 | 2 | P1 | CONTENT | About and Team pages | X-02 | new routes | verified facts only | BLOCKED | company facts |
| T-033 | 2 | P2 | CONTENT | Privacy and Terms pages | X-08 | new routes | published | BLOCKED | legal text |
| T-034 | 2 | P2 | FRONTEND | Visible breadcrumbs and related links | T-030 | components | every page linked both ways | BACKLOG | |
| T-040 | 3 | P2 | CONTENT | Insights section and 20 editorial briefs | T-031, X-02 | new routes | named authors, reviewed | BACKLOG | |
| T-041 | 3 | P2 | DOCUMENTATION | Off-page authority plan (Google Business Profile, Bing Places, directories, outreach drafts) | X-02 | docs | drafts ready for approval | BACKLOG | needs address and legal name |
| T-050 | 4 | P2 | BACKEND, ANALYTICS | Admin SEO & GEO module: overview, technical audit crawler, redirects | T-022 | admin | truthful empty states, role checks | BACKLOG | |
| T-051 | 4 | P2 | ANALYTICS | Search Console, GA4, PageSpeed/CrUX, Bing integrations | X-12 | admin, lib | disconnected state without credentials | BACKLOG | |
| T-052 | 4 | P3 | ANALYTICS | GEO prompt benchmark (100 prompts) and recommendations | X-12 | admin, lib | sampled results stored with provider and cost | BACKLOG | |
