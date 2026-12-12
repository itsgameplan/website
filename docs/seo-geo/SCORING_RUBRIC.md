# Scoring rubric

Two 100-point scores. A criterion earns its points only when it has been checked and passed.
Unmeasured criteria earn 0 and are listed as coverage gaps, so a score is always reported with its measured coverage.

Marks: P = verified pass, F = verified fail, U = not yet measured, X = depends on something outside the repository.

## SEO

| Category | Pts | Criteria (points) |
|---|---:|---|
| Crawlability and indexability | 20 | robots.txt valid and reachable (3) · sitemap lists every indexable URL and nothing else (4) · self-referencing canonical on every page (4) · correct status codes, single-hop host/protocol redirects (3) · private and staging areas not indexable (3) · sitemap submitted and pages indexed in Search Console (3, X) |
| Metadata and on-page | 15 | unique localized title 20–65 chars (4) · unique description 70–165 chars (3) · one `<h1>`, logical headings (3) · Open Graph and Twitter with image (3) · descriptive image alt text (2) |
| Content quality and relevance | 20 | essential copy in server HTML, no client-only facts (5) · a substantive page per approved service (6) · portfolio/case-study pages with verified outcomes (4) · FAQs answering real questions (2) · no thin or duplicate pages (3) |
| Architecture and internal linking | 10 | every page reachable in ≤2 clicks by crawlable links (4) · breadcrumbs (2) · related-content links between services, cases, insights (2) · no broken links or chains (2) |
| Performance and Core Web Vitals | 15 | lab LCP ≤2.5 s, CLS ≤0.1 mobile (5) · Lighthouse perf ≥90 mobile / ≥95 desktop (4) · field CWV pass in CrUX (6, X) |
| International and local | 10 | correct `lang`/`dir` (2) · reciprocal hreflang with x-default (4) · localized metadata, not machine-literal (2) · hreflang in sitemap (2) |
| Authority and trust | 10 | Organization data consistent on site (2) · named leadership and about page (2) · consistent third-party profiles (3, X) · credible external references/backlinks (3, X) |

## GEO

| Category | Pts | Criteria (points) |
|---|---:|---|
| AI crawler accessibility | 15 | search/answer crawlers explicitly allowed (5) · training crawlers follow an approved policy (3) · public pages return 200 to those user agents at the CDN (4, X) · content readable without JavaScript (3) |
| Company entity clarity | 20 | one verified company profile used everywhere (5) · stable Organization/WebSite ids (4) · legal name, HQ, founding date, leadership published (6, X) · no contradicting descriptions on or off site (5, X) |
| Machine-readable content | 15 | valid JSON-LD on every page (6) · semantic HTML landmarks (3) · Service/FAQ/Breadcrumb entities matching visible copy (4) · validated in Rich Results Test / Schema validator (2, X) |
| Answer-ready content | 20 | a direct "what does Gameplan do" statement (4) · question-led sections per service (8) · specific process and deliverables (4) · stated limits and eligibility (4) |
| Evidence and citation potential | 15 | case studies with verified numbers (6) · named authors and dates (4) · original research or data (5) |
| Topical authority | 10 | insights covering the five topic clusters (6) · internal linking between clusters (4) |
| Measured AI visibility | 5 | benchmark of prompts run and tracked over time (5, X) |

## Scores

| | Baseline (production, 2026-12-12) | After Waves 0–1 (branch, local production build) | Points measured |
|---|---|---|---|
| SEO | 30 / 100 | 60 / 100 | 79 |
| GEO | 21 / 100 | 46 / 100 | 70 |

The external audit's 60 / 45 used an unknown rubric and cannot be compared with these numbers.

### SEO detail (baseline → now)

- Crawlability 9 → 17: robots F→P, sitemap F→P, canonical F→P, status P, private areas P; Search Console X.
- Metadata 6 → 15.
- Content 5 → 10: server HTML F→P, venture FAQ P, no thin pages P; service and case-study pages F (Wave 2).
- Architecture 6 → 6: reachability P, no broken internal links P; visible breadcrumbs and related links F.
- Performance 0 → 0: U. No lab or field run yet.
- International 4 → 10.
- Authority 0 → 2: on-site Organization data P; leadership/about F; third-party items X.

### GEO detail

- Crawler access 5 → 11: allow rules F→P, training policy F→P (held, pending approval), no-JS reading F→P; CDN behaviour X.
- Entity clarity 2 → 9: single profile F→P, stable ids F→P; legal facts and off-site consistency X.
- Machine-readable 3 → 13: JSON-LD F→P, landmarks P, entities P; external validator X.
- Answer-ready 6 → 8: direct statement now in descriptions and structured data; per-service question content F.
- Evidence 3 → 3, Topical 2 → 2: Wave 2/3 content.
- Measured visibility 0: X.

100/100 is not reachable from code alone: the remaining points depend on approved content, external profiles and measurements.
