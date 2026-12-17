/**
 * Checks the settings once, when the server or the worker starts. Names only: values are never read out or logged.
 * A missing required setting stops a production start, so the host keeps the running version. An optional feature
 * that is switched on but not set up only gives a warning; it stays off and the rest works.
 */
type Env = Record<string, string | undefined>;

export function checkConfig(env: Env = process.env) {
  const has = (name: string) => Boolean(env[name]?.trim());
  const on = (name: string) => env[name]?.trim().toLowerCase() === "true";
  const errors: string[] = [], warnings: string[] = [];
  const needs = (feature: string, ...names: string[]) => {
    const missing = names.filter((n) => !has(n));
    if (missing.length) warnings.push(`${feature} is switched on but stays off: ${missing.join(", ")} missing.`);
  };

  const target = env.DATABASE_TARGET?.trim().toLowerCase();
  if (target && target !== "local" && target !== "production") errors.push('DATABASE_TARGET must be "local" or "production".');
  else if (target === "local" ? !has("LOCAL_DATABASE_URL") : !has("PRODUCTION_DATABASE_URL") && !has("DATABASE_URL")) errors.push(target === "local" ? "LOCAL_DATABASE_URL is missing." : "PRODUCTION_DATABASE_URL (or DATABASE_URL) is missing.");
  if (!has("BETTER_AUTH_SECRET")) errors.push("BETTER_AUTH_SECRET is missing.");
  else if (env.BETTER_AUTH_SECRET!.trim().length < 32) warnings.push("BETTER_AUTH_SECRET is shorter than 32 characters.");
  if (!has("BETTER_AUTH_URL")) errors.push("BETTER_AUTH_URL is missing.");

  const storage = ["AWS_ENDPOINT_URL_S3", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_REGION"];
  if (storage.some(has)) { const missing = storage.filter((n) => !has(n)); if (missing.length) warnings.push(`Object storage is only partly set up: ${missing.join(", ")} missing.`); }
  if (on("PROJECT_INTELLIGENCE_ENABLED")) {
    if (on("GMAIL_INTEGRATION_ENABLED")) needs("Gmail", "GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "GOOGLE_OAUTH_REDIRECT_URI", "INTELLIGENCE_TOKEN_ENCRYPTION_KEY");
    if (on("GMAIL_PUSH_SYNC_ENABLED")) needs("Gmail push", "GMAIL_PUBSUB_TOPIC", "GMAIL_PUSH_AUDIENCE", "GMAIL_PUSH_SERVICE_ACCOUNT");
    if (on("CLAUDE_INTELLIGENCE_ENABLED")) {
      if (env.INTELLIGENCE_AI_PROVIDER?.trim().toLowerCase() === "mock") warnings.push("INTELLIGENCE_AI_PROVIDER=mock: results come from simple rules, not from Claude.");
      else needs("Claude", "ANTHROPIC_API_KEY", "ANTHROPIC_FAST_MODEL", "ANTHROPIC_REASONING_MODEL");
    }
  }
  if (on("DEMO_HOSTING_ENABLED")) needs("Demo hosting", "GITHUB_APP_CLIENT_ID", "GITHUB_APP_SLUG", "GITHUB_APP_PRIVATE_KEY", "CLOUDFLARE_DEMO_ACCOUNT_ID", "CLOUDFLARE_DEMO_API_TOKEN");
  if (has("INTELLIGENCE_CRON_SECRET") && env.INTELLIGENCE_CRON_SECRET!.trim().length < 32) warnings.push("INTELLIGENCE_CRON_SECRET is shorter than 32 characters, so the tick address refuses every call.");
  return { errors, warnings };
}

/** Logs what is wrong. False: a required setting is missing. */
export function reportConfig(who: string, env: Env = process.env) {
  const { errors, warnings } = checkConfig(env);
  for (const w of warnings) console.warn(`[config] ${who}: ${w}`);
  for (const e of errors) console.error(`[config] ${who}: ${e} See docs/release/ENVIRONMENT_VARIABLES.md.`);
  return errors.length === 0;
}
