import type { MetadataRoute } from "next";
import { robotsPolicy } from "@/lib/seo/crawlers";

export default function robots(): MetadataRoute.Robots {
  return robotsPolicy();
}
