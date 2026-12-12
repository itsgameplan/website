import { test } from "node:test";
import assert from "node:assert/strict";
import { seoCopy } from "../../i18n/seo";
import { programs } from "../../i18n/programs";
import { locales } from "../../i18n/translations";
import { robotsPolicy, SEARCH_CRAWLERS, TRAINING_CRAWLERS } from "../../lib/seo/crawlers";
import { pageGraph, serializeJsonLd } from "../../lib/seo/jsonld";
import { pageMetadata } from "../../lib/seo/metadata";
import { NOINDEX_SOURCES, REDIRECTS } from "../../lib/seo/redirects";
import { sitemapEntries } from "../../lib/seo/sitemap";
import { PRODUCTION_ORIGIN, languageAlternates, pageUrl, publicPages } from "../../lib/seo/site";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON-LD nodes are free-form
type Node = Record<string, any>;
const langs = (m: ReturnType<typeof pageMetadata>) => m.alternates?.languages as Record<string, string>;

test("every public page has a unique localized title and a description of sensible length", () => {
  const titles = new Set<string>(), descriptions = new Set<string>();
  for (const locale of locales) for (const page of publicPages) {
    const { title, description } = seoCopy[locale][page];
    assert.ok(title.length >= 20 && title.length <= 65, `${locale}/${page} title length ${title.length}`);
    assert.ok(description.length >= 70 && description.length <= 165, `${locale}/${page} description length ${description.length}`);
    titles.add(title); descriptions.add(description);
  }
  assert.equal(titles.size, locales.length * publicPages.length);
  assert.equal(descriptions.size, locales.length * publicPages.length);
});

test("canonicals are self-referencing, absolute and on the www https origin", () => {
  assert.equal(pageMetadata("en", "home").alternates?.canonical, "https://www.itsgameplan.com/en");
  assert.equal(pageMetadata("ar", "home").alternates?.canonical, "https://www.itsgameplan.com/ar");
  for (const locale of locales) for (const page of publicPages) {
    const canonical = pageMetadata(locale, page).alternates?.canonical as string;
    assert.equal(canonical, pageUrl(locale, page));
    assert.ok(canonical.startsWith(`${PRODUCTION_ORIGIN}/${locale}`));
    assert.ok(!canonical.endsWith("/"));
  }
});

test("hreflang is reciprocal and carries x-default", () => {
  for (const page of publicPages) {
    const en = langs(pageMetadata("en", page)), ar = langs(pageMetadata("ar", page));
    assert.deepEqual(en, ar);
    assert.deepEqual(Object.keys(en).sort(), ["ar", "en", "x-default"]);
    assert.equal(en.en, pageUrl("en", page));
    assert.equal(en.ar, pageUrl("ar", page));
    assert.equal(en["x-default"], pageUrl("en", page));
  }
});

test("social cards: localized, with an absolute image", () => {
  const m = pageMetadata("ar", "advisory");
  assert.equal(m.openGraph?.locale, "ar_AR");
  assert.equal(m.openGraph?.url, pageUrl("ar", "advisory"));
  const image = (m.openGraph?.images as { url: string }[])[0];
  assert.equal(image.url, "https://www.itsgameplan.com/og-image.png");
  assert.deepEqual(m.robots, { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 });
});

test("sitemap lists each language version once, with the same alternates as the page", () => {
  const entries = sitemapEntries();
  assert.equal(entries.length, publicPages.length * locales.length);
  assert.equal(new Set(entries.map((e) => e.url)).size, entries.length);
  for (const page of publicPages) for (const locale of locales) {
    const entry = entries.find((e) => e.url === pageUrl(locale, page));
    assert.ok(entry, `${locale}/${page} missing`);
    assert.deepEqual(entry.alternates?.languages, languageAlternates(page));
  }
  assert.ok(entries.every((e) => !/\/(client|admin|api)(\/|$)/.test(e.url)));
  assert.deepEqual(sitemapEntries(false), []);
});

test("robots: search crawlers allowed, training crawlers held back, staging closed", () => {
  const rules = robotsPolicy(true, "disallow").rules as { userAgent: string | string[]; allow?: string; disallow?: string | string[] }[];
  const forAgent = (ua: string) => rules.find((r) => (Array.isArray(r.userAgent) ? r.userAgent : [r.userAgent]).includes(ua));
  for (const ua of ["Googlebot", "bingbot", "OAI-SearchBot", "PerplexityBot", "Claude-SearchBot"]) {
    assert.equal(forAgent(ua)?.allow, "/", ua);
    assert.deepEqual(forAgent(ua)?.disallow, ["/api/"]);
  }
  for (const ua of ["GPTBot", "ClaudeBot", "Google-Extended", "CCBot"]) assert.equal(forAgent(ua)?.disallow, "/", ua);
  assert.equal(SEARCH_CRAWLERS.filter((ua) => TRAINING_CRAWLERS.includes(ua)).length, 0);
  assert.equal(robotsPolicy(true).sitemap, "https://www.itsgameplan.com/sitemap.xml");
  assert.equal(forAgent("*")?.allow, "/");
  // approving training removes the block and nothing else
  const allowed = robotsPolicy(true, "allow").rules as { userAgent: string | string[] }[];
  assert.ok(!allowed.some((r) => Array.isArray(r.userAgent) && r.userAgent.includes("GPTBot")));
  assert.deepEqual(robotsPolicy(false), { rules: [{ userAgent: "*", disallow: "/" }] });
});

test("redirects: permanent, no chains, no loops, never to the bare home page", () => {
  const sources = new Set(REDIRECTS.map((r) => r.source));
  assert.equal(sources.size, REDIRECTS.length);
  const current = new Set(locales.flatMap((l) => [...publicPages.map((p) => new URL(pageUrl(l, p)).pathname), `/${l}/client`]));
  for (const r of REDIRECTS) {
    assert.equal(r.permanent, true);
    assert.ok(!sources.has(r.destination), `${r.source} chains`);
    assert.notEqual(r.source, r.destination);
    if (!r.destination.includes(":")) {
      assert.ok(current.has(r.destination), `${r.destination} is not a live page`);
      assert.ok(!/^\/(en|ar)$/.test(r.destination), `${r.source} dumps on the home page`);
    }
  }
  assert.ok(NOINDEX_SOURCES.includes("/admin/:path*") && NOINDEX_SOURCES.includes("/api/:path*"));
});

test("structured data: stable ids, every reference resolves, copy matches the page", () => {
  for (const locale of locales) for (const page of publicPages) {
    const graph = pageGraph(locale, page)["@graph"] as Node[];
    const ids = new Set(graph.map((n) => n["@id"]).filter(Boolean));
    assert.ok(ids.has("https://www.itsgameplan.com/#organization"));
    assert.ok(ids.has("https://www.itsgameplan.com/#website"));
    assert.ok(ids.has(`${pageUrl(locale, page)}#webpage`));
    const refs: string[] = [];
    JSON.stringify(graph, (_k, v) => { if (v && typeof v === "object" && Object.keys(v).length === 1 && typeof v["@id"] === "string") refs.push(v["@id"]); return v; });
    for (const ref of refs) assert.ok(ids.has(ref), `${locale}/${page}: dangling ${ref}`);
    assert.equal(graph.some((n) => n["@type"] === "BreadcrumbList"), page !== "home");
    const text = JSON.stringify(graph);
    for (const banned of ["aggregateRating", "Review", "award", "foundingDate", "parentOrganization", "subOrganization"]) assert.ok(!text.includes(`"${banned}"`), banned);
  }
  const faq = (pageGraph("en", "venture")["@graph"] as Node[]).find((n) => n["@type"] === "FAQPage");
  assert.deepEqual(faq?.mainEntity.map((q: Node) => q.name), programs.en.venture.faq.map((f) => f.q));
  assert.deepEqual(faq?.mainEntity.map((q: Node) => q.acceptedAnswer.text), programs.en.venture.faq.map((f) => f.a));
});

test("JSON-LD serialization cannot close its script tag", () => {
  const out = serializeJsonLd({ name: "</script><script>alert(1)</script>", note: "a & b  " });
  assert.ok(!out.includes("<") && !out.includes(">") && !out.includes("&") && !out.includes(" "));
  assert.deepEqual(JSON.parse(out), { name: "</script><script>alert(1)</script>", note: "a & b  " });
});
