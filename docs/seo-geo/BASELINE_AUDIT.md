# Baseline audit (2026-12-12)

Measured on production (`https://www.itsgameplan.com`) with plain HTTP requests, and on the repository at commit `ca5f84c`.
Production matched the repository for every item below.

## Stack

Next.js 16.4.5 (App Router, `cacheComponents`), React 19, Tailwind 4, Prisma/Postgres, Better Auth, hosted on Render behind Cloudflare.
Public pages are prerendered. Languages: `/en`, `/ar` (RTL) under `app/[lang]`. Content is in code (`i18n/*.ts`); there is no CMS for public pages.
Admin (`/admin`) and client portal (`/[lang]/client`) are behind sign-in.

## Findings

| # | Finding | Evidence | Severity | Status |
|---|---|---|---|---|
| B-01 | No `robots.txt` | 404 on production | P0 | Fixed (T-005) |
| B-02 | No XML sitemap | 404 on production | P0 | Fixed (T-006) |
| B-03 | No canonical on any page | production HTML | P0 | Fixed (T-007) |
| B-04 | No hreflang | production HTML | P0 | Fixed (T-007) |
| B-05 | Homepage counters render `0` brands, `0` industries in server HTML | `useState(0)` in `built-section.tsx` | P0 | Fixed (T-003) |
| B-06 | Tabbed content missing from HTML: 2 of 3 audiences, 5 of 6 capabilities, 3 of 4 process steps (Advisory); 2 of 3 deals, 3 of 4 stages (Venture Program) | only the active panel was rendered | P0 | Fixed (T-004) |
| B-07 | Generic titles: home `Gameplan`; others `ADVISORY · Gameplan` etc. | production HTML | P1 | Fixed (T-007) |
| B-08 | No Open Graph or Twitter tags, no social image | production HTML | P1 | Fixed (T-007, T-013) |
| B-09 | No structured data | production HTML | P1 | Fixed (T-008) |
| B-10 | Private areas rely on a `noindex` meta tag only; API routes had nothing | headers | P1 | Fixed (T-009) |
| B-11 | All section content is invisible without JavaScript (`.gp-reveal` starts at opacity 0) | CSS | P2 | Fixed, browser check pending (T-010) |
| B-12 | Fonts load through a CSS `@import` (HTML → CSS → Google CSS → font files) | `gameplan.css` line 1 | P2 | Improved (T-011); self-hosting is T-020 |
| B-13 | Unprefixed paths (`/advisory`, `/contact` …) return 404 | production | P2 | Fixed (T-012) |
| B-14 | Images are plain `<img>` PNG/JPG (sachets ~380 KB each, team photo 250 KB), no AVIF/WebP | `public/` | P2 | READY (T-021) |
| B-15 | Public copy is thin for commercial search: one Advisory page, one Venture page, no service, portfolio, case study, about or insights pages | route inventory | P1 | BLOCKED (Wave 2) |
| B-16 | ASL App Store / Google Play buttons are disabled placeholders | `advisory-section.tsx` | P3 | Open, needs real links |

## Checked and found correct

- `http://` → `https://` and apex → `www` are single 301s. `/` → `/en` or `/ar` is a 307 by browser language.
- Unknown paths and unknown languages return a real 404.
- `<html lang>` and `dir="rtl"` are correct. Each page has exactly one `<h1>`.
- Admin and client portal pages already carried `noindex`; their data is behind sign-in (verified in code, not by penetration test).
- Language switch links point to the equivalent page.

## Legacy site

The earlier site on this domain was a single-page app (March to July 2025; a "Launching Soon" placeholder before that).
It had no inner URLs: `/contact`, `/services`, `/company` and `/case-studies` never existed, and no legacy URL is in search results today.
Details and sources: `REDIRECT_MAP.md`, `ENTITY_GRAPH.md`.

## Not measured

Core Web Vitals and Lighthouse (no lab run yet), Search Console coverage, backlinks, AI citation rate. These score 0 until measured.
