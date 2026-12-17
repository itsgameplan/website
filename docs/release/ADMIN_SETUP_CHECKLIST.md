# Setup checklist

Skip what is already done.

**Core**
- [ ] Database address, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` set in Render
- [ ] `INTELLIGENCE_AI_PROVIDER` is not `mock`
- [ ] Every page of the site's address works over HTTPS
- [ ] Node 24; no older `NODE_VERSION` in Render
- [ ] Health check `/api/health`
- [ ] Storage: four variables, private bucket
- [ ] Copies of the secrets in the company's password manager

**Worker**
- [ ] Background worker with the same variables, shutdown delay 300 s

**When you want the feature** ([order](FEATURE_FLAGS.md), [guides](EXTERNAL_INTEGRATIONS.md))
- [ ] GitHub App, installed by an organisation owner
- [ ] Separate Cloudflare account and token
- [ ] Anthropic key, models, budgets; also a spending limit at Anthropic
- [ ] Google project, client and consent screen
- [ ] First client application with the telemetry SDK

**People**
- [ ] Roles in Settings, Members; finance access only where needed
- [ ] An owner for each demo a salesperson should see
