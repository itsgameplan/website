# Implementation log

## 2026-12-12: Waves 0 and 1 (core)

Created
- `lib/seo/site.ts`: origin, company profile, public page registry, URL and hreflang helpers
- `lib/seo/metadata.ts`: `pageMetadata(locale, page)`
- `lib/seo/jsonld.tsx`: graph builders, safe serializer, `<PageJsonLd>`
- `lib/seo/crawlers.ts`, `app/robots.ts`: crawler policy
- `lib/seo/sitemap.ts`, `app/sitemap.ts`
- `lib/seo/redirects.ts`: redirects and noindex header sources
- `i18n/seo.ts`: titles, descriptions, breadcrumb labels (en, ar)
- `app/llms.txt/route.ts`
- `public/og-image.png`
- `tests/seo/seo.test.ts`
- `docs/seo-geo/*`

Modified
- `app/[lang]/layout.tsx`: metadataBase, font `<link>` tags, no-JS fallback styles
- `app/[lang]/page.tsx` and the `advisory`, `venture-program`, `verticals`, `contact` pages: shared metadata and JSON-LD
- `components/sections/built-section.tsx`: counters keep the real number in HTML
- `components/advisory-page.tsx`, `components/venture-page.tsx`: all tab panels rendered
- `app/gameplan.css` (font `@import` removed), `app/pages.css` (`.gp-swap[hidden]`)
- `next.config.ts`: redirects and `X-Robots-Tag` headers from `lib/seo/redirects.ts`
- `proxy.ts`: `Vary: Accept-Language`

Removed: nothing. Database: no changes. Dependencies: none added.
