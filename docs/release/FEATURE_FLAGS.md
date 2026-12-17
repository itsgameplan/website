# Switches and activation order

Change a switch on website **and** worker, then restart both. Wait a few working days between stages.

| Stage | Switch on | First | Ready when | Back |
| --- | --- | --- | --- | --- |
| 1 Core: sign-in, projects, finance, documents, portal | Nothing | Storage keys for documents | [Checklist](POST_DEPLOYMENT_CHECKLIST.md) passes | Roll back the deploy |
| 2 Demos | `DEMO_HOSTING_ENABLED` | GitHub App, separate Cloudflare account, worker | One static demo goes online, updates and is deleted | Off. Demos already online **stay online**: unpublish them first |
| 3 Planning | `PROJECT_INTELLIGENCE_ENABLED`, `CLAUDE_INTELLIGENCE_ENABLED` | API key, models, budgets, worker | `npm run planning:eval` is good, one real plan reviewed | Off. JSON import works without AI |
| 4 Mail and suggestions | `GMAIL_INTEGRATION_ENABLED`, `AI_PROJECT_SUGGESTIONS_ENABLED`, `AI_PROJECT_SUMMARIES_ENABLED`, `CLAUDE_EMAIL_PROCESSING_ENABLED`; optional `GMAIL_SEND_ENABLED`, `GMAIL_PUSH_SYNC_ENABLED` | Google setup; the team knows what is read | One mailbox for a week | Off. Imported mail stays until members disconnect and delete |
| 5 Automatic tasks | `AI_AUTO_TASKS_ENABLED`, and the setting of one project | Live evaluation at 95% or better | Two weeks without a wrong task | Off: every project only suggests. Tasks can be undone |
| 6 Product monitoring | No switch: per project, under AI | Worker, one staging application | One day matches the provider's bill | Pause or end the deployment |

Stages 2 and 6 don't depend on 3 to 5. If a key is missing the feature stays off and the rest works. `PROJECT_INTELLIGENCE_ENABLED=false` stops mail and analysis at once; reply drafts stop only without the API key or with a budget of 0.

Production may already have some of these on. Read the current values in Render before following the order.
