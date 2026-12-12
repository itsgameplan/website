import { seoCopy } from "@/i18n/seo";
import { COMPANY, pageUrl, publicPages } from "@/lib/seo/site";

/**
 * /llms.txt: a plain-text guide to the official pages, for AI assistants that look for one.
 * A courtesy only; no search engine treats it as a ranking or access signal.
 */
export function GET() {
  const lines = [
    `# ${COMPANY.name}`,
    "",
    `> ${COMPANY.description.en}`,
    "",
    `Contact: ${COMPANY.email}`,
    "",
    "## Pages (English)",
    ...publicPages.map((p) => `- [${seoCopy.en[p].title}](${pageUrl("en", p)}): ${seoCopy.en[p].description}`),
    "",
    "## الصفحات (العربية)",
    ...publicPages.map((p) => `- [${seoCopy.ar[p].title}](${pageUrl("ar", p)}): ${seoCopy.ar[p].description}`),
    "",
  ];
  return new Response(lines.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
