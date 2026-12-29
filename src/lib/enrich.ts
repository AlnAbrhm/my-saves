import {
  extractArticleText,
  htmlToPlainText,
  stripLeadTitleAndDate,
} from "./extract-text";
import {
  detectLinkKind,
  isIconMediaUrl,
  readableFallbackTitle,
} from "./link-kind";
import { fetchPageMeta } from "./metadata";
import type { PreviewData } from "./preview-types";
import { safeFetch } from "./ssrf";

function excerptOf(text: string, n = 280): string {
  const t = text.trim();
  if (t.length <= n) return t;
  return t.slice(0, n).replace(/\s+\S*$/, "") + "…";
}

/** Real hero media only — never favicons / site icons. */
function contentImage(
  url: string | null | undefined,
): string | null {
  if (!url || isIconMediaUrl(url)) return null;
  return url;
}

async function oembedJson(
  endpoint: string,
): Promise<Record<string, unknown> | null> {
  try {
    const res = await safeFetch(endpoint, {
      accept: "application/json",
      maxBytes: 200_000,
    });
    if (res.status < 200 || res.status >= 300) return null;
    const ctype = res.contentType.toLowerCase();
    const text = res.body.toString("utf8").trim();
    // TikTok sometimes answers 200 text/html (challenge / app shell) instead of JSON.
    if (ctype.includes("text/html") || text.startsWith("<")) return null;
    if (!ctype.includes("json") && !text.startsWith("{")) return null;
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function tiktokHandle(url: string): string | null {
  try {
    return new URL(url).pathname.match(/@([^/]+)/)?.[1] ?? null;
  } catch {
    return null;
  }
}

async function enrichYoutube(
  url: string,
  id: string,
  short: boolean,
): Promise<PreviewData> {
  const oe = await oembedJson(
    `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`,
  );
  const title = typeof oe?.title === "string" ? oe.title : null;
  const author = typeof oe?.author_name === "string" ? oe.author_name : null;
  const thumb =
    typeof oe?.thumbnail_url === "string"
      ? oe.thumbnail_url
      : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
  return {
    kind: "video",
    text: title,
    excerpt: title,
    author,
    media_url: thumb,
    media_type: "image",
    embed: { provider: "youtube", id, thumbnail_url: thumb },
    site_name: short ? "YouTube Shorts" : "YouTube",
  };
}

async function enrichVimeo(url: string, id: string): Promise<PreviewData> {
  const oe = await oembedJson(
    `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url)}`,
  );
  const title = typeof oe?.title === "string" ? oe.title : null;
  const author = typeof oe?.author_name === "string" ? oe.author_name : null;
  const thumb =
    typeof oe?.thumbnail_url === "string" ? oe.thumbnail_url : null;
  return {
    kind: "video",
    text: title,
    excerpt: title,
    author,
    media_url: thumb,
    media_type: thumb ? "image" : null,
    embed: { provider: "vimeo", id, thumbnail_url: thumb },
    site_name: "Vimeo",
  };
}

async function enrichX(url: string): Promise<PreviewData | null> {
  const oe = await oembedJson(
    `https://publish.twitter.com/oembed?url=${encodeURIComponent(url)}&omit_script=true`,
  );
  if (!oe) return null;
  const author = typeof oe.author_name === "string" ? oe.author_name : null;
  const author_url = typeof oe.author_url === "string" ? oe.author_url : null;
  const html = typeof oe.html === "string" ? oe.html : "";
  const text = htmlToPlainText(html)
    .replace(/\s*pic\.twitter\.com\/\S+/g, "")
    .trim();
  if (!text && !author) return null;
  const meta = await fetchPageMeta(url);
  const media = contentImage(meta.image_url);
  return {
    kind: "social",
    text: text || meta.description,
    excerpt: excerptOf(text || meta.description || ""),
    author,
    author_url,
    media_url: media,
    media_type: media ? "image" : null,
    favicon_url: meta.favicon_url,
    site_name: "X",
  };
}

async function enrichReddit(url: string): Promise<PreviewData | null> {
  const cleaned = url.split("?")[0].replace(/\/$/, "");
  const candidates = [
    cleaned + ".json",
    cleaned.replace("://www.reddit.com", "://old.reddit.com") + ".json",
    cleaned.replace("://reddit.com", "://old.reddit.com") + ".json",
  ];
  try {
    let res: Awaited<ReturnType<typeof safeFetch>> | null = null;
    for (const jsonUrl of candidates) {
      try {
        const attempt = await safeFetch(jsonUrl, {
          accept: "application/json",
          maxBytes: 800_000,
        });
        if (attempt.status >= 200 && attempt.status < 300) {
          res = attempt;
          break;
        }
      } catch {
        /* try next */
      }
    }
    if (!res) return null;
    const data = JSON.parse(res.body.toString("utf8")) as unknown;
    const post = (
      data as {
        data?: { children?: { data?: Record<string, unknown> }[] };
      }[]
    )?.[0]?.data?.children?.[0]?.data;
    if (!post) return null;
    const title = typeof post.title === "string" ? post.title : null;
    const selftext = typeof post.selftext === "string" ? post.selftext : "";
    const author =
      typeof post.author === "string" ? `u/${post.author}` : null;
    const previewImages = (
      post.preview as
        | { images?: { source?: { url?: string } }[] }
        | undefined
    )?.images?.[0]?.source?.url;
    const media = contentImage(
      (typeof previewImages === "string"
        ? previewImages.replace(/&amp;/g, "&")
        : null) ||
        (typeof post.thumbnail === "string" &&
        post.thumbnail.startsWith("http")
          ? post.thumbnail
          : null) ||
        (typeof post.url === "string" &&
        /\.(jpg|jpeg|png|gif|webp)/i.test(post.url)
          ? (post.url as string)
          : null),
    );
    const text = [title, selftext].filter(Boolean).join("\n\n").trim();
    if (!text) return null;
    return {
      kind: "social",
      text,
      excerpt: excerptOf(text),
      author,
      media_url: media,
      media_type: media ? "image" : null,
      site_name: "Reddit",
    };
  } catch {
    return null;
  }
}

/**
 * TikTok's oEmbed from many server IPs returns embed HTML only — no
 * title / author / thumbnail. Still build a playable card from the URL
 * handle + video id; never fall back to a stretched favicon.
 */
async function enrichTikTok(
  url: string,
  id?: string,
): Promise<PreviewData | null> {
  const handle = tiktokHandle(url);
  // Official oEmbed endpoint; encodeURIComponent on the page URL only (once).
  const oe = await oembedJson(
    `https://www.tiktok.com/oembed?format=json&url=${encodeURIComponent(url)}`,
  );
  const videoId =
    id ||
    (typeof oe?.embed_product_id === "string" ? oe.embed_product_id : null) ||
    url.match(/\/video\/(\d+)/)?.[1] ||
    null;
  if (!videoId && !oe) return null;

  const oeTitle =
    typeof oe?.title === "string" && oe.title.trim() ? oe.title.trim() : null;
  const oeAuthor =
    typeof oe?.author_name === "string" && oe.author_name.trim()
      ? oe.author_name.trim()
      : null;
  const thumb = contentImage(
    typeof oe?.thumbnail_url === "string" ? oe.thumbnail_url : null,
  );
  const author = oeAuthor || (handle ? `@${handle}` : null);
  const title =
    oeTitle ||
    (handle ? `TikTok · @${handle}` : null) ||
    "TikTok video";

  return {
    kind: videoId ? "video" : "social",
    text: oeTitle || title,
    excerpt: oeTitle || title,
    author,
    media_url: thumb,
    media_type: thumb ? "image" : null,
    embed: videoId
      ? { provider: "tiktok", id: videoId, thumbnail_url: thumb }
      : null,
    site_name: "TikTok",
  };
}

async function enrichInstagram(url: string): Promise<PreviewData | null> {
  const oe = await oembedJson(
    `https://www.instagram.com/api/v1/oembed?url=${encodeURIComponent(url)}`,
  );
  if (!oe) return null;
  const title = typeof oe.title === "string" ? oe.title : null;
  const author = typeof oe.author_name === "string" ? oe.author_name : null;
  const thumb = contentImage(
    typeof oe.thumbnail_url === "string" ? oe.thumbnail_url : null,
  );
  if (!title && !thumb && !author) return null;
  return {
    kind: "social",
    text: title,
    excerpt: title ? excerptOf(title) : null,
    author,
    media_url: thumb,
    media_type: thumb ? "image" : null,
    site_name: "Instagram",
  };
}

async function enrichDirectMedia(
  url: string,
  media_type: "image" | "video" | "audio",
): Promise<PreviewData> {
  try {
    const head = await safeFetch(url, { method: "HEAD", maxBytes: 1024 });
    const ct = head.contentType.toLowerCase();
    if (ct.startsWith("image/")) media_type = "image";
    else if (ct.startsWith("video/")) media_type = "video";
    else if (ct.startsWith("audio/")) media_type = "audio";
  } catch {
    /* keep guessed type */
  }
  return {
    kind: "media",
    media_url: url,
    media_type,
    excerpt: null,
    text: null,
  };
}

async function enrichArticle(url: string): Promise<PreviewData> {
  const meta = await fetchPageMeta(url);
  try {
    const res = await safeFetch(url, { maxBytes: 1_200_000 });
    if (res.status < 200 || res.status >= 300) {
      return ogFallback(meta, url, "fetch_status");
    }
    const html = res.body.toString("utf8");
    const extracted = extractArticleText(html, meta.title);
    if (!extracted) {
      return ogFallback(meta, url, "no_readable_text");
    }
    const media = contentImage(meta.image_url);
    const body = stripLeadTitleAndDate(extracted.text, meta.title);
    return {
      kind: "article",
      text: body,
      excerpt: excerptOf(body),
      media_url: media,
      media_type: media ? "image" : null,
      favicon_url: meta.favicon_url,
      site_name: meta.site_name,
    };
  } catch {
    return ogFallback(meta, url, "fetch_failed");
  }
}

function ogFallback(
  meta: Awaited<ReturnType<typeof fetchPageMeta>>,
  url: string,
  reason: string,
): PreviewData {
  const media = contentImage(meta.image_url);
  return {
    kind: "og",
    text: meta.description,
    excerpt: meta.description
      ? excerptOf(meta.description)
      : meta.title || readableFallbackTitle(url),
    media_url: media,
    media_type: media ? "image" : null,
    favicon_url: meta.favicon_url,
    site_name: meta.site_name,
    fallback_reason: reason,
  };
}

function isGenericSiteTitle(title: string, url: string): boolean {
  const t = title.trim().toLowerCase();
  if (!t || t.length < 3) return true;
  try {
    const host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
    const brand = host.split(".")[0];
    if (t === brand || t === host) return true;
    if (previewSiteAliases(brand).has(t)) return true;
  } catch {
    /* ignore */
  }
  return false;
}

function previewSiteAliases(brand: string): Set<string> {
  const map: Record<string, string[]> = {
    instagram: ["instagram", "instagram · threads"],
    reddit: ["reddit", "reddit - dive into anything"],
    tiktok: ["tiktok", "tiktok - make your day"],
    x: ["x", "twitter"],
    twitter: ["x", "twitter"],
  };
  return new Set((map[brand] || [brand]).map((s) => s.toLowerCase()));
}

function resolveTitle(
  url: string,
  preview: PreviewData,
  metaTitle: string | null,
): string | null {
  if (preview.kind === "article") {
    return metaTitle || readableFallbackTitle(url);
  }
  if (preview.kind === "video") {
    return (
      preview.text ||
      preview.excerpt ||
      metaTitle ||
      readableFallbackTitle(url)
    );
  }
  if (preview.kind === "social") {
    const line = (preview.text || preview.excerpt || "").split("\n")[0]?.trim();
    return line?.slice(0, 200) || metaTitle || readableFallbackTitle(url);
  }
  if (preview.kind === "media") {
    return metaTitle || "Image";
  }
  // og / blocked — never leave a bare URL; skip generic login-wall site titles
  const derived = readableFallbackTitle(url);
  if (!metaTitle || isGenericSiteTitle(metaTitle, url)) return derived;
  return metaTitle;
}

/**
 * Fetch and structure link contents at save time.
 * Never throws — returns OG fallback on failure.
 */
export async function enrichLinkContents(url: string): Promise<{
  preview: PreviewData;
  title: string | null;
  description: string | null;
  image_url: string | null;
}> {
  const detected = detectLinkKind(url);
  let preview: PreviewData;
  let pageMeta: Awaited<ReturnType<typeof fetchPageMeta>> | null = null;

  try {
    switch (detected.kind) {
      case "youtube":
        preview = await enrichYoutube(url, detected.id!, false);
        break;
      case "youtube_short":
        preview = await enrichYoutube(url, detected.id!, true);
        break;
      case "vimeo":
        preview = await enrichVimeo(url, detected.id!);
        break;
      case "x":
        preview =
          (await enrichX(url)) ||
          ogFallback((pageMeta = await fetchPageMeta(url)), url, "x_oembed_failed");
        break;
      case "reddit": {
        const reddit = await enrichReddit(url);
        const redditEmbed = detected.id
          ? ({ provider: "reddit" as const, id: detected.id })
          : null;
        if (reddit) {
          preview = { ...reddit, embed: redditEmbed };
        } else {
          pageMeta = await fetchPageMeta(url);
          preview = {
            ...ogFallback(pageMeta, url, "reddit_json_failed"),
            // Browser-side embed.reddit.com — server JSON is blocked
            kind: redditEmbed ? "social" : "og",
            embed: redditEmbed,
            site_name: "Reddit",
            excerpt: readableFallbackTitle(url),
          };
        }
        break;
      }
      case "tiktok":
        preview =
          (await enrichTikTok(url, detected.id)) ||
          ogFallback(
            (pageMeta = await fetchPageMeta(url)),
            url,
            "tiktok_oembed_failed",
          );
        break;
      case "instagram": {
        const ig = await enrichInstagram(url);
        const igEmbed = detected.id
          ? ({ provider: "instagram" as const, id: detected.id })
          : null;
        if (ig) {
          preview = { ...ig, embed: igEmbed };
        } else {
          pageMeta = await fetchPageMeta(url);
          preview = {
            ...ogFallback(pageMeta, url, "instagram_oembed_failed"),
            kind: igEmbed ? "social" : "og",
            embed: igEmbed,
            site_name: "Instagram",
            excerpt: readableFallbackTitle(url),
          };
        }
        break;
      }
      case "direct_image":
        preview = await enrichDirectMedia(url, "image");
        break;
      case "direct_video":
        preview = await enrichDirectMedia(url, "video");
        break;
      case "direct_audio":
        preview = await enrichDirectMedia(url, "audio");
        break;
      default:
        preview = await enrichArticle(url);
    }
  } catch {
    pageMeta = await fetchPageMeta(url);
    preview = ogFallback(pageMeta, url, "enrich_exception");
  }

  if (!pageMeta && (preview.kind === "article" || preview.kind === "og")) {
    pageMeta = await fetchPageMeta(url).catch(() => null);
  } else if (!pageMeta) {
    pageMeta = await fetchPageMeta(url).catch(() => null);
  }

  const title = resolveTitle(url, preview, pageMeta?.title ?? null);
  const image_url = contentImage(preview.media_url || pageMeta?.image_url);

  return {
    preview: {
      ...preview,
      favicon_url: preview.favicon_url || pageMeta?.favicon_url || null,
    },
    title,
    description: preview.excerpt || pageMeta?.description || null,
    image_url,
  };
}
