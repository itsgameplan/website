/**
 * Feature flags for Project Intelligence. Every flag is OFF unless its env var is exactly "true",
 * and a flag that needs credentials also reports itself off while those credentials are missing,
 * so an unconfigured deploy behaves exactly like one without the feature.
 */
const on = (name: string) => (process.env[name] ?? "").trim().toLowerCase() === "true";
const has = (...names: string[]) => names.every((n) => Boolean(process.env[n]?.trim()));

export function intelligenceFlags() {
  const projectIntelligence = on("PROJECT_INTELLIGENCE_ENABLED");
  const googleConfigured = has("GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "GOOGLE_OAUTH_REDIRECT_URI", "INTELLIGENCE_TOKEN_ENCRYPTION_KEY");
  const gmail = projectIntelligence && on("GMAIL_INTEGRATION_ENABLED");
  const pushConfigured = has("GMAIL_PUBSUB_TOPIC", "GMAIL_PUSH_AUDIENCE", "GMAIL_PUSH_SERVICE_ACCOUNT");
  const claudeConfigured = has("ANTHROPIC_API_KEY", "ANTHROPIC_FAST_MODEL", "ANTHROPIC_REASONING_MODEL");
  const mockAi = (process.env.INTELLIGENCE_AI_PROVIDER ?? "").trim().toLowerCase() === "mock";
  const claude = projectIntelligence && on("CLAUDE_INTELLIGENCE_ENABLED");
  return {
    /** master switch: nothing in this feature runs, renders or accepts requests without it */
    projectIntelligence,
    /** members may connect Gmail (needs OAuth client + token encryption key) */
    gmail: gmail && googleConfigured,
    gmailRequested: gmail,
    googleConfigured,
    /** members may send replies they wrote through their own Gmail (gmail.send); only ever on a person's click */
    gmailSend: gmail && googleConfigured && on("GMAIL_SEND_ENABLED"),
    /** Pub/Sub push sync; without it, sync runs on the scheduled poll */
    gmailPush: gmail && googleConfigured && on("GMAIL_PUSH_SYNC_ENABLED") && pushConfigured,
    /** Claude analysis may run at all (live provider needs credentials; mock provider needs INTELLIGENCE_AI_PROVIDER=mock) */
    claude: claude && (claudeConfigured || mockAi),
    claudeLive: claude && claudeConfigured && !mockAi,
    mockAi,
    /** analysis may read Gmail-derived text (separate gate: Google + Anthropic data terms, see SECURITY_MODEL.md) */
    claudeEmailProcessing: claude && (claudeConfigured || mockAi) && on("CLAUDE_EMAIL_PROCESSING_ENABLED"),
    suggestions: projectIntelligence && on("AI_PROJECT_SUGGESTIONS_ENABLED"),
    /** the policy may create tasks without a person, in projects set to it; off = every project only suggests */
    autoTasks: projectIntelligence && on("AI_PROJECT_SUGGESTIONS_ENABLED") && on("AI_AUTO_TASKS_ENABLED"),
    summaries: projectIntelligence && on("AI_PROJECT_SUMMARIES_ENABLED"),
  };
}

export type IntelligenceFlags = ReturnType<typeof intelligenceFlags>;

export class FeatureDisabledError extends Error {
  status = 404 as const;
  constructor(feature: string) { super(`${feature} is not enabled.`); }
}

export function requireFlag(flag: keyof IntelligenceFlags, label: string) {
  if (!intelligenceFlags()[flag]) throw new FeatureDisabledError(label);
}
