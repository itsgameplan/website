/**
 * Switch and credentials for demos deployed from GitHub to Cloudflare. Off unless DEMO_HOSTING_ENABLED is exactly "true".
 * Credentials are read from the server environment at the moment of use and are never stored, returned or logged.
 * Setup: docs/admin-upgrade/GITHUB_SETUP.md and CLOUDFLARE_SETUP.md.
 */
const env = (name: string) => process.env[name]?.trim() ?? "";
const missing = (...names: string[]) => names.filter((n) => !env(n));

export function hostingFlags() {
  const enabled = env("DEMO_HOSTING_ENABLED").toLowerCase() === "true";
  const githubMissing = missing("GITHUB_APP_CLIENT_ID", "GITHUB_APP_SLUG", "GITHUB_APP_PRIVATE_KEY");
  const cloudflareMissing = missing("CLOUDFLARE_DEMO_ACCOUNT_ID", "CLOUDFLARE_DEMO_API_TOKEN");
  return {
    enabled, githubMissing, cloudflareMissing,
    github: enabled && !githubMissing.length,
    cloudflare: enabled && !cloudflareMissing.length,
    /** pushes are noticed at once; without it the worker looks every 15 minutes */
    webhook: enabled && env("GITHUB_APP_WEBHOOK_SECRET").length >= 20,
    /** server-rendered apps (Workers Builds) need a token that belongs to a person, and a build token */
    workers: enabled && !cloudflareMissing.length && !missing("CLOUDFLARE_DEMO_BUILDS_TOKEN", "CLOUDFLARE_DEMO_BUILD_TOKEN_UUID").length,
  };
}

export const githubApp = () => ({
  clientId: env("GITHUB_APP_CLIENT_ID"), slug: env("GITHUB_APP_SLUG"), webhookSecret: env("GITHUB_APP_WEBHOOK_SECRET"),
  // a PEM has line breaks, which many hosts don't accept in a variable: base64 of the file, or the PEM with \n
  privateKey: env("GITHUB_APP_PRIVATE_KEY").startsWith("-----") ? env("GITHUB_APP_PRIVATE_KEY").replace(/\\n/g, "\n") : Buffer.from(env("GITHUB_APP_PRIVATE_KEY"), "base64").toString("utf8"),
});
export const cloudflareAccount = () => ({
  accountId: env("CLOUDFLARE_DEMO_ACCOUNT_ID"), token: env("CLOUDFLARE_DEMO_API_TOKEN"),
  buildsToken: env("CLOUDFLARE_DEMO_BUILDS_TOKEN"), buildTokenUuid: env("CLOUDFLARE_DEMO_BUILD_TOKEN_UUID"),
});
