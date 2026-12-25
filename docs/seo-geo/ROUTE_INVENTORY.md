# Route inventory

Checked on the local production build of this branch (2026-12-12). "Prod today" is what production serves now.
Each page has an Arabic twin at `/ar/...` with the same properties, `lang="ar" dir="rtl"`, and reciprocal hreflang.

> Changed 2026-12-25: `/venture-program` and `/advisory` were removed (308 to contact). `/build-my-solution` was added.
> `/marketing`, `/software` and `/operations` exist with placeholder text and are `noindex` until they have real copy.

## Public, indexable (in sitemap)

| URL | Status | Canonical | hreflang | Title (en) | H1 | Structured data | Server-rendered | Prod today |
|---|---|---|---|---|---|---|---|---|
| `/en` | 200 | self | en, ar, x-default | Gameplan \| Venture Building, Technology & Advisory | INNOVATION IS IN OUR DNA. | Organization, WebSite, WebPage, ItemList | yes | 200; no canonical, hreflang or JSON-LD; title "Gameplan" |
| `/en/venture-program` | 200 | self | same | Venture Program for Founders \| Gameplan | JOIN THE VENTURE PROGRAM. | + BreadcrumbList, Service, FAQPage | yes (all tab panels) | 200, same gaps |
| `/en/advisory` | 200 | self | same | Advisory: Strategy, Product & Tech, Partnerships \| Gameplan | WORK WITH GAMEPLAN ADVISORY. | + BreadcrumbList, Service with OfferCatalog | yes (all tab panels) | 200, same gaps |
| `/en/verticals` | 200 | self | same | Sport Verticals: Federations, Campaigns & Sponsorship \| Gameplan | OUR VERTICALS. | AboutPage, BreadcrumbList | yes | 200, same gaps |
| `/en/contact` | 200 | self | same | Contact Gameplan \| Start a Conversation | GOT A GAMEPLAN? | ContactPage, BreadcrumbList | yes | 200, same gaps |

Internal links: every page links to Venture Program, Advisory, Contact and the client portal from the header, and to the same set from the footer.
Verticals is linked from the homepage heritage chapter only (one link). No page is orphaned.

## Not indexable

| URL | Status | Protection | Search directive |
|---|---|---|---|
| `/` | 307 → `/en` or `/ar` | none needed | redirect, `Vary: Accept-Language` |
| `/[lang]/client` | 200 (sign-in form) | client session | `noindex` meta + `X-Robots-Tag` |
| `/[lang]/client/dashboard`, `/[lang]/client/projects/[id]` | 200 or redirect | client session | same |
| `/admin`, `/admin/*` | 200 (gate) | Better Auth session + roles | `noindex` meta + `X-Robots-Tag` |
| `/api/*` | varies | per route | `X-Robots-Tag`, disallowed in robots.txt |

## Machine files

`/robots.txt`, `/sitemap.xml` (10 URLs), `/llms.txt`, `/manifest.webmanifest`, `/og-image.png`. On production the first three are 404 today.
