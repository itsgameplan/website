# Redirect map

Source of truth: `lib/seo/redirects.ts` (tested in `tests/seo/seo.test.ts`: permanent, no chains, no loops, live targets).

| From | To | Type | Why | Evidence |
|---|---|---|---|---|
| `http://…` | `https://…` | 301 | protocol | Cloudflare/Render, verified on production |
| `itsgameplan.com/*` | `www.itsgameplan.com/*` | 301 | preferred host | verified on production |
| `/` | `/en` or `/ar` | 307 | language choice by browser; temporary on purpose | `proxy.ts` |
| `/en/demo`, `/ar/demo` | `/:lang/client` | 308 | demo sign-in became the client portal | existing rule |
| `/venture-program`, `/advisory`, with or without `/en`, `/ar` | `/:lang/contact` (`/en` when none) | 308 | pages removed on 2026-12-25; both offers start on the contact page | were live and in the sitemap |
| `/verticals`, `/build-my-solution`, `/contact`, `/client` | `/en/…` | 308 | current pages typed or linked without a language | new; were 404 |

## Deliberately not redirected

`/services`, `/company`, `/case-studies`: these were candidates from the external audit. Investigation found they never existed.

- The Wayback Machine holds only the root URL and three static assets for this domain (captures Nov 2024 – Jul 2025).
- The 2025 site was a single-page app with no router; its sections were in-page tabs and a `#touch` form anchor.
- `site:itsgameplan.com` returns only current `/en` and `/ar` routes.

Redirecting URLs that never existed would hide genuine 404s, so they stay 404. If Search Console later shows
real inbound links to other paths, add rows here with that evidence first.

`/#touch` (the old contact anchor) cannot be redirected by a server; it lands on the homepage, which links to Contact.
