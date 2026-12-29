export type PageMeta = {
  title: string | null;
  description: string | null;
  image_url: string | null;
  site_name: string | null;
};

const META_TIMEOUT_MS = 5000;

function attr(html: string, property: string): string | null {
  const re = new RegExp(
    `<meta[^>]+(?:property|name)=["']${property}["'][^>]+content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${property}["']`,
    "i",
  );
  const m = html.match(re);
  return m?.[1] || m?.[2] || null;
}

function titleTag(html: string): string | null {
  const m = html.match(/<title[^>]*>([^<]*)<\/title>/i);
  return m?.[1]?.trim() || null;
}

function absolutize(base: string, maybe: string | null): string | null {
  if (!maybe) return null;
  try {
    return new URL(maybe, base).toString();
  } catch {
    return null;
  }
}

/** Fetch OG/title for a URL. Never throws — returns empty fields on failure. */
export async function fetchPageMeta(url: string): Promise<PageMeta> {
  const empty: PageMeta = {
    title: null,
    description: null,
    image_url: null,
    site_name: null,
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), META_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "user-agent": "my-saves/0.1 (+private; metadata)",
        accept: "text/html,application/xhtml+xml",
      },
    });
    if (!res.ok) return empty;
    const ctype = res.headers.get("content-type") ?? "";
    if (!ctype.includes("html") && !ctype.includes("xml")) return empty;
    const html = (await res.text()).slice(0, 200_000);
    const title =
      attr(html, "og:title") || attr(html, "twitter:title") || titleTag(html);
    const description =
      attr(html, "og:description") ||
      attr(html, "description") ||
      attr(html, "twitter:description");
    const image_url = absolutize(
      url,
      attr(html, "og:image") || attr(html, "twitter:image"),
    );
    const site_name = attr(html, "og:site_name");
    return {
      title: title?.trim() || null,
      description: description?.trim() || null,
      image_url,
      site_name: site_name?.trim() || null,
    };
  } catch {
    return empty;
  } finally {
    clearTimeout(timer);
  }
}
