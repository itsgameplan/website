/** From a provider's answer to the numbers of one model call. Adapters never read content and never throw. */
export { fromAnthropic, collectAnthropic } from "./adapters/anthropic.js";
export { fromOpenAI, collectOpenAI } from "./adapters/openai.js";
export { fromGemini, collectGemini } from "./adapters/gemini.js";
export { defineAdapter, fromCustom, type Adapter, type AdapterOptions, type Found, type ProviderCall, type StreamCollector } from "./adapters/shared.js";
