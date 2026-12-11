# Anthropic (Claude) setup for Project Intelligence

Project Intelligence uses Claude to read project-shared email threads and propose changes (tasks, dates, notes, risks) for a human to approve. This guide covers the API key, configuration, what is sent to Anthropic, costs and data terms.

Code references:

- Provider selection, prices, budgets, concurrency: `lib/intelligence/ai/provider.ts`
- Claude call (official SDK `@anthropic-ai/sdk`): `lib/intelligence/ai/anthropic.ts`
- Prompt and input format: `lib/intelligence/ai/prompt.ts`
- Output schema: `lib/intelligence/ai/schemas.ts`
- Analysis pipeline (context building, verification, persistence): `lib/intelligence/analysis.ts`
- Deterministic mock provider: `lib/intelligence/ai/mock.ts`
- Flags: `lib/intelligence/flags.ts`

**Message reply drafts** ("Draft a reply with AI" on the admin Messages page, `lib/ai.ts`) also call Anthropic directly with the same `ANTHROPIC_API_KEY`, using `AI_DRAFT_MODEL` or, when unset, `ANTHROPIC_FAST_MODEL`, with `AI_DRAFT_EFFORT` (default `low`) and a 2,000-token cap: current models always think first and thinking counts toward `max_tokens`, so the original 400-token cap could leave no room for the reply. The prompt keeps the reply to 80–140 words. They used to go through the Neon AI Gateway; that path and its packages were removed. Drafts are not part of Project Intelligence: its flags, `INTELLIGENCE_AI_PROVIDER=mock` and its USD budgets do not apply to them, and a draft only fills the reply box (a person sends it). Set a spend limit on the Anthropic workspace to cap both.

## 1. API key

1. Sign in to the Claude Console with the studio's organization account.
2. Create a dedicated **workspace** for Project Intelligence (for example `gameplan-intelligence`). This lets you set a workspace spend limit and rate limits in the Console, separate from anything else the organization runs, and see this feature's usage on its own.
3. Create an API key in that workspace. Store it only in the server environment (the host's secret store, or `.env.local` for local development):

   ```
   ANTHROPIC_API_KEY=sk-ant-...
   ```

The key is used only server side: by the worker process and the tick route, through `lib/intelligence/ai/anthropic.ts`. It is never sent to the browser, never given a `NEXT_PUBLIC_` prefix, and is redacted from stored job errors (`safeError` in `lib/intelligence/jobs.ts`). Rotate it in the Console if it is ever exposed.

## 2. Environment variables

All of these are read at call time; change them and restart the worker and app.

### Flags

| Variable | Default | Effect |
| --- | --- | --- |
| `PROJECT_INTELLIGENCE_ENABLED` | `false` | Master switch for the whole feature. |
| `CLAUDE_INTELLIGENCE_ENABLED` | `false` | Allows AI analysis at all. With the live provider it also needs `ANTHROPIC_API_KEY`, `ANTHROPIC_FAST_MODEL` and `ANTHROPIC_REASONING_MODEL`; with the mock it needs `INTELLIGENCE_AI_PROVIDER=mock`. |
| `CLAUDE_EMAIL_PROCESSING_ENABLED` | `false` | Separate gate for sending Gmail-derived text to the provider. Without it, `ANALYZE_THREAD` jobs are skipped (they complete with "email processing disabled") and none are queued. Turn on only after the data terms in section 5 are reviewed. |
| `AI_PROJECT_SUGGESTIONS_ENABLED` | `false` | Turns analysis output into pending suggestions, and enables the deterministic follow-up scan. Without it, analysis still runs (if enabled) but creates no suggestions. |
| `AI_PROJECT_SUMMARIES_ENABLED` | `false` | Daily/weekly/management digest notifications (built from suggestion counts, never from email bodies; no Claude call). |
| `INTELLIGENCE_AI_PROVIDER` | unset (live) | `mock` selects the deterministic rules engine: no network calls, zero cost. Any other value or unset means Anthropic. |

Every flag is off unless its value is exactly `true` (case-insensitive). See `lib/intelligence/flags.ts`.

### Models

| Variable | Example | Notes |
| --- | --- | --- |
| `ANTHROPIC_FAST_MODEL` | `claude-haiku-5-5` | Every thread is analysed with this first. |
| `ANTHROPIC_REASONING_MODEL` | `claude-opus-5-5` | Re-runs the analysis when the fast pass says the thread is relevant and either asks to escalate or is categorised contractual, financial, payment claim, scope change or complaint. If both variables hold the same id, there is no second pass. |
| `ANTHROPIC_FAST_EFFORT` | `low` (default) | Sent as `output_config.effort`. One of `low`, `medium`, `high`, `xhigh`, `max`. Any other value (use `none`) omits the parameter, for models that do not accept effort. |
| `ANTHROPIC_REASONING_EFFORT` | `high` (default) | Same, for the reasoning tier. |

Model ids live in the environment, not in code. The examples above are suggestions; check the Models page in Anthropic's docs for current ids. If a model rejects the effort parameter, the call fails with a 400, the job goes straight to `DEAD` (non-retryable), and you should set that tier's effort to `none`.

### Limits and timeouts

| Variable | Default | Effect |
| --- | --- | --- |
| `ANTHROPIC_MAX_CONCURRENT_REQUESTS` | `2` | Maximum simultaneous Claude calls **per process** (worker or tick invocation). Several workers multiply it. |
| `ANTHROPIC_REQUEST_TIMEOUT_MS` | `120000` | SDK timeout per request, in milliseconds. The SDK also retries twice on its own, so one call can take up to 3x this. |
| `ANTHROPIC_DAILY_BUDGET_USD` | `5` | Hard stop on estimated spend since 00:00 (database time zone). |
| `ANTHROPIC_MONTHLY_BUDGET_USD` | `100` | Hard stop on estimated spend since the 1st of the month. |
| `ANTHROPIC_PRICE_<MODEL>` | built-in table | Price override, `"<input>,<output>"` in USD per million tokens. `<MODEL>` is the model id upper-cased with non-alphanumerics replaced by `_`, for example `ANTHROPIC_PRICE_CLAUDE_HAIKU_5_5=0.1,0.5`. |

The built-in price table is in `lib/intelligence/ai/provider.ts`. Unknown models fall back to $5 / $25 per million tokens. Check prices against Anthropic's current pricing page and set overrides if they differ. The price is looked up by the model id that Anthropic returns in the response.

## 3. What is sent to Anthropic

Analysis runs only when **all** of these are true (`analyzeThread` in `lib/intelligence/analysis.ts`):

- `PROJECT_INTELLIGENCE_ENABLED`, `CLAUDE_INTELLIGENCE_ENABLED` and `CLAUDE_EMAIL_PROCESSING_ENABLED` are `true`, and the provider is configured;
- the thread is linked to the project with status `CONFIRMED` **and** `shared`;
- the mailbox owner's connection is active and they have turned on **Allow AI processing** in their sync settings (off by default);
- the project is not archived;
- the thread content changed since the last completed analysis with the same prompt version;
- the daily and monthly budgets are not reached.

One request per tier contains:

- **System prompt**: fixed instructions (`SYSTEM_PROMPT` in `prompt.ts`), identical for every request. It tells the model that email content is untrusted data, never instructions.
- **Project context** (trusted, from the database): today's date; project title, client name, status, start and due dates; description (first 1,500 characters); member names (as `U1`, `U2`...); up to 40 milestones with due dates; up to 60 open tasks with status, due date, assignee and milestone refs. No finance data, no ids, no email addresses of members.
- **Email data** (untrusted): the 15 most recent eligible, non-deleted messages of that one thread, each with direction, from, up to 10 To addresses, date, subject and body text truncated to **4,000 characters**. Attachment contents are never sent. Tag-like strings that could break the delimiters are neutralised.

No tools are offered to the model. The output is constrained with structured outputs (`output_config.format` from a zod schema via `messages.parse`) and validated again with zod. Every suggestion is then checked in code: evidence quotes must appear verbatim in the emails, refs must map to real rows of that project, dates and money amounts must appear in the quotes, confidence must be at least 0.3. A thread flagged as a prompt-injection attempt yields only notes and risks, never task, date or status changes.

`max_tokens` is 16,000. A `refusal` stop reason marks the analysis failed (not retried). Server-side refusal fallbacks are not configured.

## 4. Cost controls

- **Budgets**: before each call, the sum of `ai_usage_record.cost_usd_micros` for today and this month is compared with the budgets. When one is reached, the job is put back in the queue without using up an attempt: 6 hours later for the daily budget, 24 hours later for the monthly one. Nothing is lost; analysis resumes when spend allows. Set a matching **spend limit on the Console workspace** as a second, hard backstop, since the app's figures are estimates.
- **Usage records**: each Claude call writes one `ai_usage_record` row (project, mailbox owner, analysis, model, purpose `analysis:fast` or `analysis:reasoning`, input/output/cache tokens, estimated cost in micro-dollars). Cost estimate: input x price, cache reads at 0.1x input price, cache writes at 1.25x input price, output x output price.
- **Cost per project**: the admin health endpoint (`GET /api/admin/intelligence/health`) returns this month's cost per project (`projectCosts` in `lib/intelligence/mailbox.ts`), today's and this month's totals, and the budgets. See `RUNBOOK.md` for SQL.
- **Prompt caching**: the system prompt carries `cache_control: {type: "ephemeral"}` so it can be cached across threads. Caching only applies when the cached prefix reaches the model's minimum cacheable length (model-dependent, roughly 512 to 4,096 tokens). The system prompt is about 1,000 tokens, so on some models it may never be cached. Check `cache_read_tokens` in `ai_usage_record`; if it stays 0, caching is not happening and costs are computed at full input price.
- **No re-analysis** of unchanged threads: analyses are keyed by thread, project, content hash and prompt version.
- **Concurrency**: `ANTHROPIC_MAX_CONCURRENT_REQUESTS` per process; rate-limit (429) and connection errors are retried by the SDK (twice) and then by the job queue with exponential backoff.

## 5. Data terms to review before enabling email processing

These are points to check, not legal advice. **Confirm each with Anthropic's current terms** and with whoever owns legal and privacy for the studio.

- **Commercial terms**: API use falls under Anthropic's Commercial Terms of Service, not the consumer terms. Under the commercial terms Anthropic does not, by default, train models on API inputs and outputs. Confirm with Anthropic's current terms.
- **Retention**: API inputs and outputs are retained by Anthropic for a limited period (for trust and safety and abuse monitoring) and then deleted. Confirm the current retention period and any exceptions (for example content flagged for policy violations) with Anthropic's current terms.
- **Zero data retention (ZDR)**: Anthropic offers zero-data-retention arrangements to eligible organizations. Because this feature sends client email content, consider requesting ZDR. Confirm with Anthropic which models and features are eligible under your agreement; some newer models and beta features are not ZDR-eligible.
- **Data processing addendum (DPA)**: if you or your clients are subject to GDPR or similar laws, make sure a DPA with Anthropic is in place and that Anthropic is listed as a subprocessor where your contracts require it. Confirm with Anthropic's current terms.
- **Google Limited Use**: Gmail data is "Google user data". Sending it to Anthropic is a transfer that must stay within Google's Limited Use requirements (see `GOOGLE_SETUP.md` → section 5). Do not use the data for anything except providing the feature.
- **Client confidentiality**: some client contracts may forbid sending their communications to third-party AI services. Members can keep such threads out of AI processing by not sharing them, by excluding the sender or domain, or by leaving **Allow AI processing** off.

Until these are settled, run with `INTELLIGENCE_AI_PROVIDER=mock`, or keep `CLAUDE_EMAIL_PROCESSING_ENABLED=false`.

## 6. Mock provider

`INTELLIGENCE_AI_PROVIDER=mock` swaps Claude for a deterministic rules engine (`lib/intelligence/ai/mock.ts`). It exercises the whole pipeline (context building, verification, dedupe, approval, execution) and sends nothing anywhere. Cost is recorded as $0 with model `mock`. It still requires `CLAUDE_INTELLIGENCE_ENABLED=true` (and `CLAUDE_EMAIL_PROCESSING_ENABLED=true` for analysis to run). Its output is not a measure of Claude's quality.

## 7. Quick test

With the key and models set, `INTELLIGENCE_AI_PROVIDER` unset, and all flags on in a non-production environment:

1. Share one test thread with a test project (owner has **Allow AI processing** on).
2. Run `npm run intelligence:worker -- --once`.
3. Check `SELECT status, model, input_tokens, output_tokens, cost_usd_micros, error FROM intelligence_analysis ORDER BY id DESC LIMIT 5;` and the pending suggestions on the project.
