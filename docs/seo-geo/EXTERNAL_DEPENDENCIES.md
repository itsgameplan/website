# External dependencies and approvals

Nothing below can be completed from the repository. Each item names what is needed and what it unblocks.

## Needs a business decision

| ID | Needed | Unblocks |
|---|---|---|
| X-01 | The approved list of services Gameplan sells today (which of AI, AI agents, automation, software, web/mobile, data, SEO/GEO, strategy, governance, branding, marketing, manufacturing, market entry, sports consulting, sponsorship …) | All Wave 2 service pages, keyword map, FAQ content |
| X-02 | Company facts for publication: legal name, HQ city and country, offices, founding year, leadership names, titles and bios | Organization data, About and Team pages |
| X-03 | Relationship to Momentum, ASL and Cairo Tech (owned, invested, client, built for) and any results that can be published | Portfolio and case-study pages |
| X-04 | AI training crawler policy: keep blocked or allow | `AI_TRAINING_POLICY` |
| X-05 | Confirm official profiles (Instagram, LinkedIn; TikTok and Facebook?) and update the LinkedIn description to the current positioning | `sameAs`, entity consistency |
| X-06 | Real App Store / Google Play links for ASL, or remove the disabled buttons | B-16 |
| X-07 | Review of the Arabic titles and descriptions in `i18n/seo.ts` by a native speaker on the team | Arabic metadata sign-off |
| X-08 | Privacy policy and terms text | Privacy and Terms pages |

## Needs account access

| ID | Needed | Unblocks |
|---|---|---|
| X-10 | Google Search Console and Bing Webmaster Tools: verify the domain, submit `/sitemap.xml` | Index coverage, real query data |
| X-11 | Cloudflare: confirm Bot Fight Mode / WAF does not challenge OAI-SearchBot, PerplexityBot, Claude-SearchBot, bingbot | AI crawler access |
| X-12 | API credentials for Search Console, GA4, PageSpeed/CrUX, Bing; AI search APIs and a budget | Wave 4 integrations and GEO benchmark |
| X-13 | Approval to deploy this branch to production | Everything here going live |

## Measured only after launch

Field Core Web Vitals (CrUX needs traffic), indexed page count, backlinks, AI citation and mention rates.
