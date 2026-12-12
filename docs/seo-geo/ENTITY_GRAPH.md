# Entity graph and company profile

Single source in code: `COMPANY` in `lib/seo/site.ts`. Metadata, JSON-LD and `/llms.txt` read from it.

## Verified (stated on the live site or in the repository)

| Fact | Value | Source |
|---|---|---|
| Brand name | Gameplan (Arabic: جيم بلان) | site copy |
| What it does | Builds, backs and accelerates ventures; Venture Program (cash, services or both for equity); Advisory for institutions, companies, federations | `i18n/programs.ts` |
| Advisory capabilities | Strategy · Product & tech · Brand & content · Partnerships · Events & delivery · Data & insight | same |
| Industries built in | Consumer goods, beauty, wellness, F&B, earth moving & construction, precious metals (7 brands, 6 industries) | `built-section.tsx` |
| Shown as built with Gameplan | Momentum (momentumhydrate.com), ASL (aslbullion.com), Cairo Tech | site copy; no ownership claim is encoded |
| Region | MENA (federations and institutions "all over the MENA region") | `i18n/translations.ts` |
| Contact | marketing@itsgameplan.com | `lib/site-links.ts` |
| Profiles | instagram.com/gameeplan, linkedin.com/company/gameeplan | site footer, 2025 site |
| Sport heritage | Federation management, sports election campaigns, specialist projects, athlete sponsorship (Omar Assar) | `/verticals` |

## Graph (JSON-LD)

`#organization` (Organization) is the publisher of `#website` (WebSite). Each page is a `…#webpage` node that is part of the
website, is about the organization and points to its `…#breadcrumb`.
Advisory and Venture Program are `Service` nodes with `provider → #organization`. Advisory carries an `OfferCatalog` of its six capabilities.
The Venture page carries `FAQPage` (the same five questions as on the page). Home carries an `ItemList` of the three ventures.

## Not verified: do not publish until confirmed

| Item | Why it is held |
|---|---|
| Legal name, registration, founding date | LinkedIn says founded 2025; the domain showed "© 2024 Its Game Plan". |
| Headquarters and offices | The 2025 site claimed five offices (North Carolina, Germany, Indonesia, Egypt, Dubai). The current site states none. "Egypt-based" is in the brief but not on the site. |
| Leadership | Public posts name a CEO and two co-founders. Not on the site; needs consent and bios. |
| AI / custom software / AI agents as services | Proposed in the brief. The site only says "apps, platforms and data, built and run by our own team". |
| Ownership or equity in Momentum, ASL, Cairo Tech | The site says "built with"; the relationship type is not stated. |
| TikTok and Facebook profiles | Linked from the 2025 site only. |

## Contradictions to resolve off-site

- LinkedIn's long description still says "sports investment and consulting company … 60 athletes across 7 sports and 4 continents".
- Name variants in the wild: "Its Game Plan", "Game Plan", "GamePlan", "Gameplan". Use **Gameplan** everywhere.
- 2025 Instagram posts are sports-agency content; the current bio matches the new positioning.
