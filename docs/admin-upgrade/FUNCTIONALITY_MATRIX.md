# Functionality matrix

State after Wave 1 (15 Dec 2026). "Evidence" is how it was checked: **U** unit/service tests, **E** end-to-end over HTTP, **B** in the browser, **R** code read only. Everything ran on synthetic data.

Classes: Working and complete · Working with limitations · Partially implemented · Broken · Missing · Requires external configuration · Requires further verification.

| Area | Wave 0 | After Wave 1 | Evidence | What is limited |
| --- | --- | --- | --- | --- |
| Authentication (staff) | Working and complete | Working and complete | E B | Login rate limit trusts `X-Forwarded-For` |
| Roles and members | Broken (a removed member could not return) | Working and complete | U E | – |
| Dashboard | Working with limitations | Working and complete | U E B | – |
| Demos | Working with limitations | Working and complete | U B | Cover upload not exercised (no storage in tests) |
| Demo folders | Working with limitations | Working and complete | U B | – |
| Demo guests | Working and complete | Requires further verification | U | Not re-tested by hand in this wave |
| Projects | Broken (dates moved a day, concurrent edits lost) | Working and complete | U E B | Teammate filter offers only "Assigned to me" |
| Archived projects | Partially implemented (no way back) | Working and complete | U E B | List shows the latest 200 |
| Project folders | Working and complete | Working and complete | U B | – |
| Project members | Working and complete | Working and complete | U E | – |
| Contracts and finance | Working with limitations | Working and complete | U E B | Collected is one running total, not separate payments |
| Milestones | Partially implemented | Working and complete | U B | No drag to reorder |
| Tasks | Working with limitations | Working and complete | U E B | All of a project's tasks load at once |
| Documents | Working with limitations | Requires further verification | U | Real upload and download need storage credentials |
| Notifications | Working with limitations | Working with limitations | U | In-app only; no live push |
| Client accounts and portal | Working with limitations | Working and complete | U E B | – |
| Project discussions | Broken beyond 500 comments | Working and complete | U E B | No threaded replies; new messages need a refresh |
| Website messages | Working and complete | Working and complete | U B | – |
| Email (Gmail) | Requires external configuration | Requires external configuration | U | Tested against a fake Gmail only |
| Project Intelligence | Broken (filters lost, hidden threads) | Working with limitations | U B | Failed suggestions can't be retried |
| AI providers and budget | Broken (untracked calls, budget overspend) | Working with limitations | U, race on Postgres | Real Anthropic calls not made; a timed-out call may be billed but is not recorded |
| Background worker | Working with limitations | Requires further verification | U | Worker process not run end to end |
| Settings | Working with limitations | Working and complete | B R | – |

## Added in Wave 2 (16 Dec 2026)

| Area | State | Evidence | What is limited |
| --- | --- | --- | --- |
| Demo to project conversion | Working and complete | U E B, race on Postgres | The accepted commit and deployment stay empty until Wave 3 |
| Sales role | Working and complete | U E B | – |
| Delivery status, manager, ongoing service | Working and complete | U E B | – |
| Signed contract | Requires further verification | U E | Real upload and download need storage credentials |

## Added in Wave 3 (16 Dec 2026)

Everything that talks to GitHub or Cloudflare ran against a simulator, never a real account.

| Area | State | Evidence | What is limited |
| --- | --- | --- | --- |
| Demos with their own link | Working and complete | U B | – |
| Archive and restore a demo | Working and complete | U B | – |
| Deploy from GitHub, automatic updates, history, retry | Requires external configuration | U B, race on Postgres | Not yet run on real accounts |
| Private demos through Cloudflare Access | Requires external configuration | U | As above; a guest's end needs the worker to run |
| Server apps on Workers | Requires external configuration | U | The least certain part; see DEPLOYMENT_ARCHITECTURE |
| Convert a deployed demo | Working and complete | U B | – |

## Added in Wave 4 (16 Dec 2026)

| Area | State |
| --- | --- |
| Import a plan from JSON | Works, no AI needed |
| Plan from a document or brief | Works with the stand-in; real model not yet measured |
| Review, approve, revise | Works |
| Task dependencies | Shown in the task window; edited in a plan |

## Added in Wave 5 (16 Dec 2026)

| Area | State |
| --- | --- |
| Work from shared Gmail, portal messages, team comments, website messages | Works with the stand-in; real model not yet measured |
| Automatic tasks | Works, off by default (two switches) |
| Scope check against the approved plan | Works |
| Duplicate protection | Works; across languages only as good as the AI |
| Retry after failures and empty budget | Works |

## Added in Wave 6A and 6B (16 Dec 2026)

| Area | State |
| --- | --- |
| Classification, applications, keys, event intake, SDK | Works locally; no real client application connected yet |
| Prices and cost | Works; built-in prices count from 16 Dec 2026 |
| Production Intelligence over all projects | Works |
| AI tab: overview, usage, behaviour, performance, budgets, deployments | Works |
| Budgets, forecast, warnings | Works |
| Provider invoices | Works, entered by hand |
| Asking questions about the figures (Wave 6C) | Not built |
