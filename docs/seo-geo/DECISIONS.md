# Decisions

| ID | Decision | Reason |
|---|---|---|
| D-001 | Canonical origin is `https://www.itsgameplan.com`; override with `NEXT_PUBLIC_SITE_URL`. Any other origin is served `noindex`, a closed robots.txt and an empty sitemap. | Matches the live redirects; keeps staging out of search without extra config. |
| D-002 | `x-default` points to the English page. | Only `/` is language-neutral and it is a redirect; sub-pages have no neutral version. |
| D-003 | `/` stays a 307 by browser language, with `Vary: Accept-Language`. | A permanent redirect would pin one language in caches. |
| D-004 | robots.txt allows search and answer-engine crawlers and disallows model-training crawlers. One constant, `AI_TRAINING_POLICY` in `lib/seo/crawlers.ts`, flips it. | The brief forbids authorising training without a company policy, and leaving those crawlers unnamed authorises them by default. Tokens were checked on each vendor's own docs on 2026-12-12: OpenAI (developers.openai.com/api/docs/bots), Anthropic (support.claude.com/en/articles/8896518), Perplexity (docs.perplexity.ai), Google (developers.google.com/crawling/docs), Apple (support.apple.com/en-us/119829), Amazon, Meta, Mistral, DuckDuckGo, Common Crawl. Bytespider has no official page. Google-Extended does not affect Search or AI Overviews. ChatGPT-User, Perplexity-User and Meta's fetcher may ignore robots.txt. Bing has no separate Copilot token; it plans page-level AI preferences from February 2027. |
| D-005 | Private areas get an `X-Robots-Tag: noindex` header and stay crawlable; only `/api/` is disallowed in robots.txt. | A page blocked in robots.txt can still be listed by URL; a crawlable noindex cannot. |
| D-006 | No redirects for `/services`, `/company`, `/case-studies`. | They never existed (see `REDIRECT_MAP.md`). |
| D-007 | Homepage title follows the brief ("Venture Building, Technology & Advisory"); the description leaves out "AI", "software development", "manufacturing" and "Egypt" until confirmed. | Those claims are not on the site (see `ENTITY_GRAPH.md`). |
| D-008 | Inactive tab panels are rendered with the `hidden` attribute instead of being left out. | Puts all copy in the HTML; the entry animation still replays because `display` toggles. |
| D-009 | Counters render the real number and drop to 0 only when the heading is about to fade in. | Crawlers and no-JS readers get the fact; the visible animation is unchanged. |
| D-010 | Social image is a static 1200×630 PNG (brand navy, white logo), shared by both languages. | No runtime cost, no Arabic font issues. |
| D-011 | Fonts moved from a CSS `@import` to `<link>` tags with preconnect. Self-hosting through `next/font` is deferred (T-020). | Removes one blocking hop without touching the many CSS rules that name the font families. |
| D-012 | `/llms.txt` is published as a courtesy list of official pages. | Cheap; Google states it does not use it, so no score depends on it. |
| D-013 | Sitemap `lastmod` is a per-page date in `PUBLIC_PAGES`, updated by hand on real content changes. | A build-time date would claim changes that did not happen. |
| D-014 | Subagents were used for independent research only (legacy URLs, crawler docs); code was written in one stream. | The Wave 0–1 changes touch the same few files; parallel writers would have conflicted. |
