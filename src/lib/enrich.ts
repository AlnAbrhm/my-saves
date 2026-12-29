import { extractArticleText, htmlToPlainText } from "./extract-text";
import { detectLinkKind } from "./link-kind";
import { fetchPageMeta } from "./metadata";
import type { PreviewData } from "./preview-types";
import { safeFetch } from "./ssrf";

function excerptOf(text: string, n = 280): string {
  const t = text.trim();
  if (t.length <= n) return t;
  return t.slice(0, n).replace(/\s+\S*$/, "") + "…";
}

async function oembedJson(endpoint: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await safeFetch(endpoint, {
      accept: "application/json",
      maxBytes: 200_000,
    });
    if (res.status < 200 || res.status >= 300) return null;
    return JSON.parse(res.body.toString("utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function enrichYoutube(url: string, id: string, short: boolean): Promise<PreviewData> {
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
  const thumb = typeof oe?.thumbnail_url === "string" ? oe.thumbnail_url : null;
  return {
    kind: "video",
    text: title,
    excerpt: title,
    author,
    media_url: thumb,
    media_type: "image",
    embed: { provider: "vimeo", id, thumbnail_url: thumb },
    site_name: "Vimeo",
  };
}

async function enrichX(url: string): Promise<PreviewData | null> {
  const oe = await oembedJson(
    `https://publish.twitter.com/oembed?url=${encodeURIComponent(url)}&omit_script=true`,
  );
  if (!oe) return null;
  // oEmbed html is ignored — only plain fields
  const author = typeof oe.author_name === "string" ? oe.author_name : null;
  const author_url = typeof oe.author_url === "string" ? oe.author_url : null;
  const html = typeof oe.html === "string" ? oe.html : "";
  const text = htmlToPlainText(html).replace(/\s*pic\.twitter\.com\/\S+/g, "").trim();
  if (!text && !author) return null;
  const meta = await fetchPageMeta(url);
  return {
    kind: "social",
    text: text || meta.description,
    excerpt: excerptOf(text || meta.description || ""),
    author,
    author_url,
    media_url: meta.image_url,
    media_type: meta.image_url ? "image" : null,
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
    const post = (data as { data?: { children?: { data?: Record<string, unknown> }[] } }[])?.[0]
      ?.data?.children?.[0]?.data;
    if (!post) return null;
    const title = typeof post.title === "string" ? post.title : null;
    const selftext = typeof post.selftext === "string" ? post.selftext : "";
    const author = typeof post.author === "string" ? `u/${post.author}` : null;
    const previewImages = (
      post.preview as { images?: { source?: { url?: string } }[] } | undefined
    )?.images?.[0]?.source?.url;
    const media =
      (typeof previewImages === "string"
        ? previewImages.replace(/&amp;/g, "&")
        : null) ||
      (typeof post.thumbnail === "string" && post.thumbnail.startsWith("http")
        ? post.thumbnail
        : null) ||
      (typeof post.url === "string" &&
      /\.(jpg|jpeg|png|gif|webp)/i.test(post.url)
        ? (post.url as string)
        : null);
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

async function enrichTikTok(url: string, id?: string): Promise<PreviewData | null> {
  const oe = await oembedJson(
    `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`,
  );
  if (!oe) return null;
  const title = typeof oe.title === "string" ? oe.title : null;
  const author = typeof oe.author_name === "string" ? oe.author_name : null;
  const thumb = typeof oe.thumbnail_url === "string" ? oe.thumbnail_url : null;
  const videoId =
    id ||
    (typeof oe.embed_product_id === "string" ? oe.embed_product_id : null) ||
    url.match(/\/video\/(\d+)/)?.[1] ||
    null;
  return {
    kind: videoId ? "video" : "social",
    text: title,
    excerpt: title,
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
  // Public oEmbed often requires a token now — try, else null → OG fallback
  const oe = await oembedJson(
    `https://www.instagram.com/api/v1/oembed?url=${encodeURIComponent(url)}`,
  );
  if (!oe) return null;
  const title = typeof oe.title === "string" ? oe.title : null;
  const author = typeof oe.author_name === "string" ? oe.author_name : null;
  const thumb = typeof oe.thumbnail_url === "string" ? oe.thumbnail_url : null;
  if (!title && !thumb) return null;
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
      return ogFallback(meta, "fetch_status");
    }
    const html = res.body.toString("utf8");
    const extracted = extractArticleText(html, meta.title);
    if (!extracted) {
      return ogFallback(meta, "no_readable_text");
    }
    return {
      kind: "article",
      text: extracted.text,
      excerpt: extracted.excerpt,
      media_url: meta.image_url || meta.favicon_url,
      media_type: meta.image_url ? "image" : null,
      site_name: meta.site_name,
    };
  } catch {
    return ogFallback(meta, "fetch_failed");
  }
}

function ogFallback(
  meta: Awaited<ReturnType<typeof fetchPageMeta>>,
  reason: string,
): PreviewData {
  return {
    kind: "og",
    text: meta.description,
    excerpt: meta.description ? excerptOf(meta.description) : meta.title,
    media_url: meta.image_url || meta.favicon_url,
    media_type: meta.image_url ? "image" : null,
    site_name: meta.site_name,
    fallback_reason: reason,
  };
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
        preview = (await enrichX(url)) || ogFallback(await fetchPageMeta(url), "x_oembed_failed");
        break;
      case "reddit":
        preview =
          (await enrichReddit(url)) ||
          ogFallback(await fetchPageMeta(url), "reddit_json_failed");
        break;
      case "tiktok":
        preview =
          (await enrichTikTok(url, detected.id)) ||
          ogFallback(await fetchPageMeta(url), "tiktok_oembed_failed");
        break;
      case "instagram":
        preview =
          (await enrichInstagram(url)) ||
          ogFallback(await fetchPageMeta(url), "instagram_oembed_failed");
        break;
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
    const meta = await fetchPageMeta(url);
    preview = ogFallback(meta, "enrich_exception");
  }

  const meta = preview.kind === "article" || preview.kind === "og"
    ? null
    : await fetchPageMeta(url).catch(() => null);

  return {
    preview,
    title: preview.text?.split("\n")[0]?.slice(0, 200) || meta?.title || null,
    description: preview.excerpt || meta?.description || null,
    image_url: preview.media_url || meta?.image_url || meta?.favicon_url || null,
  };
}
