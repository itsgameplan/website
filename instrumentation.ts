/** Runs once when the server starts (not during the build). */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  const { reportConfig } = await import("@/lib/config-check");
  if (!reportConfig("server") && process.env.NODE_ENV === "production") process.exit(1);
}
