export type PageMeta = {
  title: string | null;
  description: string | null;
  image_url: string | null;
  site_name: string | null;
  favicon_url: string | null;
};

const META_TIMEOUT_MS = 8000;

const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

function decodeEntities(s: string): string {
  return s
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

/** Read meta content for property/name, tolerant of attribute order and quotes. */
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
    new RegExp(
      `<meta[^>]+(?:property|name)\\s*=\\s*${esc}[^>]+content\\s*=\\s*["']([^"']+)["']`,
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
    const u = new URL(pageUrl);
    return `${u.origin}/favicon.ico`;
  } catch {
    return null;
  }
}

/** Fetch OG/title/image for a URL. Never throws — returns empty fields on failure. */
export async function fetchPageMeta(url: string): Promise<PageMeta> {
  const empty: PageMeta = {
    title: null,
    description: null,
    image_url: null,
    site_name: null,
    favicon_url: faviconFallback(url),
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), META_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "user-agent": BROWSER_UA,
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "accept-language": "en-US,en;q=0.9",
      },
    });
    if (!res.ok) return empty;
    const ctype = res.headers.get("content-type") ?? "";
    // Some hosts omit content-type or serve html as text/plain
    const looksHtml =
      ctype.includes("html") ||
      ctype.includes("xml") ||
      ctype === "" ||
      ctype.includes("text/plain");
    if (!looksHtml) return empty;
    const finalUrl = res.url || url;
    const html = (await res.text()).slice(0, 300_000);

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
  } finally {
    clearTimeout(timer);
  }
}
