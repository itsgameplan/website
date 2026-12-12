# Test results (2026-12-12, branch `seo-geo-optimization`)

| Check | Command | Result |
|---|---|---|
| Unit tests | `npm test` | 232 passed, 0 failed (223 existing + 9 new in `tests/seo/seo.test.ts`) |
| Types | `npx tsc --noEmit` | clean |
| Lint | `npx eslint app lib/seo components i18n proxy.ts next.config.ts tests/seo` | 0 errors, 7 warnings (6 existed before, all `<img>` usage) |
| Build | `npm run build` | succeeds; `/robots.txt`, `/sitemap.xml`, `/llms.txt` prerendered |

## Served HTML (local `next start`)

- `/` 307 → `/en` with `Vary: Accept-Language`. `/contact`, `/advisory`, `/venture-program` 308 → `/en/…` in one hop. `/services`, `/company`, `/case-studies`, `/en/nope` 404.
- `/admin/login`, `/en/client`, `/api/messages` send `X-Robots-Tag: noindex, nofollow`; `/en` does not.
- `/en`, `/ar/advisory`, `/en/venture-program`: localized title and description, self canonical, hreflang en/ar/x-default, `og:image`, one `<h1>`, JSON-LD parses with the expected types.
- `/en` HTML contains `7` and `6` in the counter. In a browser the count still animates on scroll (sampled 2, 4, 5, 6, 7).
- `/ar/advisory` HTML contains 3 audience, 6 capability and 4 process panels; exactly one of each is visible, and clicking a tab swaps it.
- `/en/venture-program` HTML contains all 4 stage panels.
- No browser console errors on home or advisory.

The browser animation and tab checks were run before the final lint fix to the counter hook. After it, the build, types, unit tests and the counter value in served HTML (`/ar`: 7 and 6) were re-run; the animation was not re-sampled in a browser.

## Not run

Lighthouse and Core Web Vitals, visual-regression screenshots, a JavaScript-disabled browser pass, end-to-end tests (the repository has
no browser test runner), Google Rich Results Test and the Schema.org validator (need a public URL), production checks (not deployed).
