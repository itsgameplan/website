import { pool } from "@/lib/db";
import { DemoError } from "@/lib/demos";
import { checkCloudflare } from "@/lib/hosting/cloudflare";
import { githubApp, hostingFlags } from "@/lib/hosting/config";
import { ProviderError } from "@/lib/hosting/provider-error";
import { allowRepository, asDemoError, availableAccounts, connectGithub, disconnectGithub, githubState, recordCheck, syncRepositories } from "@/lib/hosting/repositories";
import type { AppUser } from "@/lib/permissions";

/** Settings → Integrations for demo hosting. Says which variables are missing by name; never what any of them contains. */
type CloudflareDetails = { pages?: boolean; access?: boolean; pin?: boolean; workers?: boolean; message?: string };

export async function hostingSettings() {
  const flags = hostingFlags();
  const [github, checks] = await Promise.all([
    githubState(), pool.query<{ provider: string; ok: boolean; details: CloudflareDetails | string; checked_at: Date }>(`SELECT provider,ok,details,checked_at FROM hosting_check`),
  ]);
  const check = (provider: string) => {
    const c = checks.rows.find((r) => r.provider === provider);
    return c ? { ok: c.ok, checkedAt: c.checked_at.toISOString(), ...((typeof c.details === "string" ? JSON.parse(c.details) : c.details) as CloudflareDetails) } : null;
  };
  return {
    enabled: flags.enabled,
    github: { missing: flags.githubMissing, webhook: flags.webhook, installUrl: flags.github ? `https://github.com/apps/${encodeURIComponent(githubApp().slug)}/installations/new` : null, check: check("github"), ...github },
    cloudflare: { missing: flags.cloudflareMissing, serverApps: flags.workers, check: check("cloudflare") },
  };
}
export type HostingSettings = Awaited<ReturnType<typeof hostingSettings>>;

async function verifyCloudflare() {
  if (!hostingFlags().cloudflare) throw new DemoError("Set the Cloudflare variables on the server first.", 409);
  try { const can = await checkCloudflare(); await recordCheck("cloudflare", can.pages, can); }
  catch (error) { await recordCheck("cloudflare", false, { message: error instanceof ProviderError ? error.message : "The check failed." }); if (!(error instanceof ProviderError)) throw error; }
}

export async function changeHostingSettings(body: Record<string, unknown>, user: AppUser): Promise<HostingSettings | { accounts: { id: number; login: string }[] }> {
  if (!hostingFlags().enabled) throw new DemoError("Demo hosting is turned off on the server (DEMO_HOSTING_ENABLED).", 409);
  try {
    switch (body.action) {
      case "check-cloudflare": await verifyCloudflare(); break;
      case "accounts": return { accounts: await availableAccounts() };
      case "connect": await connectGithub(body.account, user.id); break;
      case "refresh": await syncRepositories(); break;
      case "disconnect": await disconnectGithub(); break;
      case "allow": await allowRepository(body.repository, body.allowed === true); break;
      default: throw new DemoError("Unknown action.", 400);
    }
  } catch (error) { asDemoError(error); }
  return hostingSettings();
}
