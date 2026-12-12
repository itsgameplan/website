import { seoCopy } from "@/i18n/seo";
import { programs } from "@/i18n/programs";
import { dictionaries, locales, type Locale } from "@/i18n/translations";
import { COMPANY, SITE_URL, absoluteUrl, pageUrl, type PublicPage } from "@/lib/seo/site";

type Node = Record<string, unknown>;

export const ORG_ID = `${SITE_URL}/#organization`;
export const WEBSITE_ID = `${SITE_URL}/#website`;

/** JSON for a <script> tag: characters that could end the tag or break a JS parser are escaped. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

export function organizationNode(locale: Locale): Node {
  return {
    "@type": "Organization",
    "@id": ORG_ID,
    name: COMPANY.name,
    alternateName: COMPANY.nameAr,
    url: `${SITE_URL}/`,
    logo: { "@type": "ImageObject", url: absoluteUrl(COMPANY.logo), width: 512, height: 512 },
    image: absoluteUrl(COMPANY.socialImage.path),
    description: COMPANY.description[locale],
    email: COMPANY.email,
    sameAs: [...COMPANY.sameAs],
    areaServed: { "@type": "Place", name: COMPANY.areaServed[locale] },
    knowsAbout: dictionaries[locale].adviseItems,
    contactPoint: { "@type": "ContactPoint", contactType: "customer service", email: COMPANY.email, availableLanguage: ["en", "ar"] },
  };
}

export function websiteNode(): Node {
  return { "@type": "WebSite", "@id": WEBSITE_ID, url: `${SITE_URL}/`, name: COMPANY.name, alternateName: COMPANY.nameAr, inLanguage: [...locales], publisher: { "@id": ORG_ID } };
}

const PAGE_TYPE: Record<PublicPage, string> = { home: "WebPage", venture: "WebPage", advisory: "WebPage", verticals: "AboutPage", contact: "ContactPage" };

function webPageNode(locale: Locale, page: PublicPage): Node {
  const url = pageUrl(locale, page);
  const copy = seoCopy[locale][page];
  return {
    "@type": PAGE_TYPE[page],
    "@id": `${url}#webpage`,
    url,
    name: copy.title,
    description: copy.description,
    inLanguage: locale,
    isPartOf: { "@id": WEBSITE_ID },
    about: { "@id": ORG_ID },
    ...(page === "home" ? {} : { breadcrumb: { "@id": `${url}#breadcrumb` } }),
  };
}

function breadcrumbNode(locale: Locale, page: PublicPage): Node {
  const url = pageUrl(locale, page);
  return {
    "@type": "BreadcrumbList",
    "@id": `${url}#breadcrumb`,
    itemListElement: [
      { "@type": "ListItem", position: 1, name: seoCopy[locale].home.crumb, item: pageUrl(locale, "home") },
      { "@type": "ListItem", position: 2, name: seoCopy[locale][page].crumb, item: url },
    ],
  };
}

/** Page-specific entities. Everything here repeats copy that is visible on the page. */
function extraNodes(locale: Locale, page: PublicPage): Node[] {
  const url = pageUrl(locale, page);
  const p = programs[locale];
  if (page === "home") {
    return [{
      "@type": "ItemList",
      "@id": `${url}#ventures`,
      name: dictionaries[locale].builtLabel,
      itemListElement: COMPANY.ventures.map((v, i) => ({
        "@type": "ListItem", position: i + 1,
        item: { "@type": "Organization", name: v.name, ...("url" in v ? { url: v.url } : {}) },
      })),
    }];
  }
  if (page === "venture") {
    return [
      {
        "@type": "Service", "@id": `${url}#service`, name: seoCopy[locale].venture.crumb, description: p.venture.intro,
        provider: { "@id": ORG_ID }, url, serviceType: p.venture.offer.map((o) => o.title),
        areaServed: { "@type": "Place", name: COMPANY.areaServed[locale] },
      },
      {
        "@type": "FAQPage", "@id": `${url}#faq`, inLanguage: locale,
        mainEntity: p.venture.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
      },
    ];
  }
  if (page === "advisory") {
    return [{
      "@type": "Service", "@id": `${url}#service`, name: seoCopy[locale].advisory.crumb, description: p.advisory.intro,
      provider: { "@id": ORG_ID }, url,
      areaServed: { "@type": "Place", name: COMPANY.areaServed[locale] },
      audience: p.advisory.audiences.map((a) => ({ "@type": "Audience", audienceType: a.label })),
      hasOfferCatalog: {
        "@type": "OfferCatalog", name: p.advisory.capTitle,
        itemListElement: p.advisory.capabilities.map((c) => ({ "@type": "Offer", itemOffered: { "@type": "Service", name: c.title, description: c.desc } })),
      },
    }];
  }
  return [];
}

/** The full graph for one page: the company, the site, the page, its breadcrumb and its own entities. */
export function pageGraph(locale: Locale, page: PublicPage): { "@context": string; "@graph": Node[] } {
  return {
    "@context": "https://schema.org",
    "@graph": [organizationNode(locale), websiteNode(), webPageNode(locale, page), ...(page === "home" ? [] : [breadcrumbNode(locale, page)]), ...extraNodes(locale, page)],
  };
}

/** Structured data for a public page, rendered on the server. */
export function PageJsonLd({ locale, page }: { locale: Locale; page: PublicPage }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(pageGraph(locale, page)) }} />;
}
