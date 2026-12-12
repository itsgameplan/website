# Rollback

Everything in Waves 0–1 is code and static files. There are no database migrations and no new dependencies.

- Whole change: revert the merge commit of `seo-geo-optimization` and redeploy.
- Robots policy only: change `AI_TRAINING_POLICY` in `lib/seo/crawlers.ts`, or delete `app/robots.ts` to return to no robots.txt.
- Redirects only: remove rows from `lib/seo/redirects.ts`. Browsers cache 308s, so a removed redirect can linger for visitors who already followed it.
- Fonts: restore the `@import` line at the top of `app/gameplan.css` and remove the `<link>` tags in `app/[lang]/layout.tsx`.
- Tab panels: remove `hidden={…}` and the `.map` wrappers in `components/advisory-page.tsx` and `components/venture-page.tsx`.

After any rollback, check `/robots.txt`, `/sitemap.xml` and one page's `<head>` on production.
