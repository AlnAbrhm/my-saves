import { safeFetch } from "./ssrf";

export type PageMeta = {
  title: string | null;
  description: string | null;
  image_url: string | null;
  site_name: string | null;
  favicon_url: string | null;
};

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, " ")
    .replace(/&mdash;/gi, "—")
    .replace(/&ndash;/gi, "–")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) =>
      String.fromCharCode(parseInt(h, 16)),
    );
}

function attr(html: string, property: string): string | null {
  const esc = property.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(
      `<meta[^>]+(?:property|name)\\s*=\\s*["']${esc}["'][^>]+content\\s*=\\s*["']([^"']+)["']`,
      "i",
    ),
    new RegExp(
      `<meta[^>]+content\\s*=\\s*["']([^"']+)["'][^>]+(?:property|name)\\s*=\\s*["']${esc}["']`,
      "i",
    ),
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m?.[1]) return decodeEntities(m[1].trim());
  }
  return null;
}

function titleTag(html: string): string | null {
  const m = html.match(/<title[^>]*>([^<]*)<\/title>/i);
  return m?.[1] ? decodeEntities(m[1].trim()) : null;
}

function linkHref(html: string, rel: string): string | null {
  const esc = rel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(
    `<link[^>]+rel\\s*=\\s*["'][^"']*${esc}[^"']*["'][^>]+href\\s*=\\s*["']([^"']+)["']|<link[^>]+href\\s*=\\s*["']([^"']+)["'][^>]+rel\\s*=\\s*["'][^"']*${esc}[^"']*["']`,
    "i",
  );
  const m = html.match(re);
  const href = m?.[1] || m?.[2];
  return href ? decodeEntities(href.trim()) : null;
}

function absolutize(base: string, maybe: string | null): string | null {
  if (!maybe) return null;
  try {
    return new URL(maybe, base).toString();
  } catch {
    return null;
  }
}

function faviconFallback(pageUrl: string): string | null {
  try {
    return `${new URL(pageUrl).origin}/favicon.ico`;
  } catch {
    return null;
  }
}

/** Fetch OG/title/image. Uses SSRF-safe fetch. Never throws. */
export async function fetchPageMeta(url: string): Promise<PageMeta> {
  const empty: PageMeta = {
    title: null,
    description: null,
    image_url: null,
    site_name: null,
    favicon_url: faviconFallback(url),
  };
  try {
    // Large marketing pages (GitHub, Vercel) exceed 300KB; head/OG still fit in a 1MB prefix.
    const res = await safeFetch(url, { maxBytes: 1_000_000 });
    if (res.status < 200 || res.status >= 300) return empty;
    const ctype = res.contentType;
    const looksHtml =
      ctype.includes("html") ||
      ctype.includes("xml") ||
      ctype === "" ||
      ctype.includes("text/plain");
    if (!looksHtml) return empty;
    const finalUrl = res.url || url;
    const html = res.body.toString("utf8");

    const title =
      attr(html, "og:title") || attr(html, "twitter:title") || titleTag(html);
    const description =
      attr(html, "og:description") ||
      attr(html, "description") ||
      attr(html, "twitter:description");
    const image_url = absolutize(
      finalUrl,
      attr(html, "og:image:secure_url") ||
        attr(html, "og:image:url") ||
        attr(html, "og:image") ||
        attr(html, "twitter:image:src") ||
        attr(html, "twitter:image") ||
        linkHref(html, "image_src"),
    );
    const site_name = attr(html, "og:site_name");
    const favicon_url =
      absolutize(
        finalUrl,
        linkHref(html, "apple-touch-icon") ||
          linkHref(html, "icon") ||
          linkHref(html, "shortcut icon"),
      ) || faviconFallback(finalUrl);

    return {
      title: title || null,
      description: description || null,
      image_url,
      site_name: site_name || null,
      favicon_url,
    };
  } catch {
    return empty;
  }
}
