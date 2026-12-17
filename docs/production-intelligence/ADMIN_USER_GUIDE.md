# Guide for admins and project managers

Reading the screens is explained in [DASHBOARD_GUIDE](DASHBOARD_GUIDE.md). This page is about the tasks around them.

| Task | Where | Who |
| --- | --- | --- |
| Say whether a product uses AI | Project, AI (also when creating a project) | Who may edit the project |
| Connect an application, make or replace a key | Project, AI, Deployments | Who may edit the project |
| Allowed features and intents, storage time | Project, AI, Deployments | Who may edit the project |
| Token budget | Project, AI, Budgets | Who may edit the project |
| Money budget | Project, AI, Budgets | Also needs finance access |
| Enter a provider's invoice | Project, AI, Budgets | Admins, and finance people with access to the project |
| Prices of models | Settings, AI prices | Admins |

## Replace a key

Create a new key. The old one keeps working for 24 hours unless you choose otherwise, so there is time to change it in the application. If a key may have leaked, revoke the old one at once: it is refused from the next request.

## Pause or end

- **Paused:** events are refused, the key stays. Use it for maintenance.
- **Ended:** all keys stop for good. The figures stay. Starting again needs a new key.

Monitoring never stops the client's application. Neither does a budget: Gameplan only warns.

## When a price changes

Add a new price with the date from which it applies. Earlier calls keep their cost. A model without a price is listed at the top of AI prices, and shows "at least" on the screens.

## Each month

1. Look at **Needs attention** in Production Intelligence.
2. Enter each provider's invoice under Budgets. The page shows the difference from what Gameplan calculated.
3. A difference above a few percent usually means calls that aren't reported, a missing price, or a key shared with something else.
