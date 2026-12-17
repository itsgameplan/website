# Quickstart: connect an application

About 30 minutes for one application with a few AI calls. The quickest way is to give [CLIENT_INTEGRATION_PROMPT](CLIENT_INTEGRATION_PROMPT.md) to Claude Code in the client's repository.

## 1. In Gameplan

1. Open the project, then **AI**. Say that the product uses AI and how complex it is.
2. Under **Deployments**, add the application: a name, an id such as `clinic-assistant`, and **Staging** first.
3. Under **Categories and storage**, list the features and intents the application will report. Others are counted as "unlisted".
4. Create a key and copy it. It is shown once.

Add a second deployment for Production later. Each has its own key.

## 2. Get the SDK

It isn't on npm. In the Gameplan repository, after `npm install` there (`npm pack` builds it first):

```
cd packages/ai-telemetry
npm pack
```

Copy the `.tgz` file into the client's repository, for example into `vendor/`, commit it, and install it there:

```
npm install ./vendor/gameplan-ai-telemetry-0.1.0.tgz
```

It needs Node 20.19 or newer and has no dependencies. It is an ES module.

## 3. Two server variables

```
GAMEPLAN_TELEMETRY_URL=https://<gameplan host>/api/telemetry/v1
GAMEPLAN_TELEMETRY_KEY=<the key>
```

Set them in the host's secret store. Never with a `NEXT_PUBLIC_`, `VITE_` or similar prefix: those end up in the browser.

## 4. Report a call

```ts
import Anthropic from "@anthropic-ai/sdk";
import { createGameplanTelemetry, fromAnthropic } from "@gameplan/ai-telemetry";

const telemetry = createGameplanTelemetry({
  endpoint: process.env.GAMEPLAN_TELEMETRY_URL,
  apiKey: process.env.GAMEPLAN_TELEMETRY_KEY,
  onError: (problem) => console.warn("gameplan telemetry", problem.code, problem.field ?? ""),
});
const anthropic = new Anthropic(), model = "claude-haiku-5-5";

const flow = telemetry.workflow({ feature: "support_chat", intent: "opening_hours" });
await flow.started();
await flow.observeModelCall(
  { provider: "anthropic", model },
  () => anthropic.messages.create({ model, max_tokens: 500, messages: [{ role: "user", content: "Hello" }] }),
  fromAnthropic,
);
await flow.completed();
```

## 5. Check

Open the project's **AI** tab and choose **Staging** in the filter. Figures appear within about a minute. If not: [TROUBLESHOOTING](TROUBLESHOOTING.md).

## Next

- Where it runs: [Next.js](NEXTJS_INTEGRATION.md), [Node](NODE_INTEGRATION.md)
- Which provider: [Anthropic](ANTHROPIC_INTEGRATION.md), [OpenAI](OPENAI_INTEGRATION.md), [Gemini](GEMINI_INTEGRATION.md), [another](GENERIC_PROVIDER_INTEGRATION.md)
- What to report: [EVENT_REFERENCE](EVENT_REFERENCE.md), [PRIVACY_CHECKLIST](PRIVACY_CHECKLIST.md)
- A complete example that runs without any provider: `packages/ai-telemetry/example`
