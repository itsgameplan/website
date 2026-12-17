/**
 * A small client application with AI, as it would look in a client's repository. Everything it knows about Gameplan is in
 * `telemetry`; everything about the user stays here.
 */
import { randomUUID } from "node:crypto";
import { defineAdapter, fromAnthropic, fromOpenAI, pseudonymize } from "@gameplan/ai-telemetry";
import { anthropic, failing, fixtureAi, openai } from "./fake-provider.mjs";

const HAIKU = "claude-haiku-5-5", GPT = "gpt-5.5";
const fromFixture = defineAdapter("fixture_ai", (r) => ({ model: r.model, providerRequestId: r.id, outcome: "success", tokens: { input: r.usage.prompt, output: r.usage.completion } }));

export function createAssistant(telemetry, secret) {
  /** One question by one person: their id is scrambled before it goes anywhere. */
  const begin = async (userId, feature, intent) => {
    const flow = telemetry.workflow({ interactionId: randomUUID(), sessionRef: await pseudonymize(userId, secret), feature, intent });
    await flow.started();
    return flow;
  };
  const ask = (flow, question) => flow.observeModelCall({ provider: "anthropic", model: HAIKU }, () => anthropic.messages.create({ model: HAIKU, messages: [{ role: "user", content: question }] }), fromAnthropic);

  return {
    /** Basic support: one question, one call. */
    async support(userId, question) {
      const flow = await begin(userId, "support_chat", "opening_hours");
      await ask(flow, question);
      await flow.completed();
    },
    /** Several calls, one task: it succeeds once, when the ticket exists, and not when a model answers. */
    async createTicket(userId, complaint) {
      const flow = await begin(userId, "ticketing", "new_ticket");
      await ask(flow, complaint);
      const draft = await flow.observeModelCall({ provider: "openai", model: GPT }, () => openai.responses.create({ model: GPT, input: complaint }), fromOpenAI);
      await ask(flow, `Check: ${draft.output_text}`);
      const ticket = { id: 4711 }; // the client's own database would write it here
      await flow.completed();
      return ticket;
    },
    /** Looks something up with a provider the SDK has no adapter for. */
    async search(userId) {
      const flow = await begin(userId, "knowledge_search", "product_question");
      await flow.observeModelCall({ provider: "fixture_ai", model: "fixture-1" }, () => fixtureAi.complete({ model: "fixture-1" }), fromFixture);
      await telemetry.trackFeature({ feature: "open_source_link", sessionRef: await pseudonymize(userId, secret) });
      await flow.completed();
    },
    /** The provider stays down: two attempts fail, and so does the task. The caller still gets the provider's error. */
    async providerDown(userId, question) {
      const flow = await begin(userId, "support_chat", "opening_hours"), provider = failing(2), first = randomUUID();
      const attempt = (meta) => flow.observeModelCall({ provider: "anthropic", model: HAIKU, ...meta }, () => provider(() => anthropic.messages.create({ model: HAIKU, messages: [{ role: "user", content: question }] })), fromAnthropic);
      try { await attempt({ eventId: first }).catch(() => attempt({ retryOf: first })); } catch (error) { await flow.failed("overloaded"); throw error; }
    },
    /** The assistant can't help and passes the conversation to a person. */
    async handOver(userId, question) {
      const flow = await begin(userId, "support_chat", "complaint");
      await ask(flow, question);
      await flow.escalate();
      await flow.completed();
    },
  };
}
