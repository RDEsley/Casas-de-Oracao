import type { MetadataRoute } from "next";
import index from "../data/churches/index.json";
import { SITE } from "../lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const url = (path: string) => new URL(path, SITE.url).href;
  return [
    // A página inicial muda quando a base é atualizada.
    { url: url("/"), lastModified: index.updatedAt, changeFrequency: "monthly", priority: 1 },
    { url: url("/apoiar"), priority: 0.3 },
    { url: url("/termos"), priority: 0.2 },
    { url: url("/privacidade"), priority: 0.2 },
  ];
}
