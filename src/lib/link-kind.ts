import type { LinkKind, PreviewEmbedProvider } from "./preview-types";

const IMAGE_EXT = /\.(avif|bmp|gif|jpe?g|png|webp|svg)(\?|#|$)/i;
const VIDEO_EXT = /\.(mp4|webm|ogg|mov|m4v)(\?|#|$)/i;
const AUDIO_EXT = /\.(mp3|wav|aac|m4a|flac|oga)(\?|#|$)/i;

export type DetectedLink = {
  kind: LinkKind;
  id?: string;
};

/** Classify a URL for enrichment. Pure — no network. */
export function detectLinkKind(raw: string): DetectedLink {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { kind: "article" };
  }
  const host = u.hostname.replace(/^www\./, "").toLowerCase();
  const path = u.pathname;

  if (IMAGE_EXT.test(path) || IMAGE_EXT.test(u.href)) {
    return { kind: "direct_image" };
  }
  if (VIDEO_EXT.test(path)) return { kind: "direct_video" };
  if (AUDIO_EXT.test(path)) return { kind: "direct_audio" };

  if (
    host === "youtu.be" ||
    host === "youtube.com" ||
    host === "m.youtube.com" ||
    host === "music.youtube.com" ||
    host.endsWith(".youtube.com")
  ) {
    if (path.startsWith("/shorts/")) {
      const id = path.split("/")[2]?.split(/[?&]/)[0];
      return id ? { kind: "youtube_short", id } : { kind: "article" };
    }
    const id =
      u.searchParams.get("v") ||
      (host === "youtu.be" ? path.slice(1).split("/")[0] : null) ||
      (path.startsWith("/embed/") ? path.split("/")[2] : null);
    return id ? { kind: "youtube", id } : { kind: "article" };
  }

  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const id = path.split("/").filter(Boolean).pop();
    return id && /^\d+$/.test(id) ? { kind: "vimeo", id } : { kind: "article" };
  }

  if (host === "x.com" || host === "twitter.com" || host === "mobile.twitter.com") {
    return { kind: "x" };
  }
  if (host === "reddit.com" || host.endsWith(".reddit.com")) {
    // id = "subreddit/postId" for allowlisted embed.reddit.com
    const m = path.match(/\/r\/([A-Za-z0-9_]+)\/comments\/([a-z0-9]+)/i);
    return m
      ? { kind: "reddit", id: `${m[1]}/${m[2]}` }
      : { kind: "reddit" };
  }
  if (host === "tiktok.com" || host.endsWith(".tiktok.com")) {
    const m = path.match(/\/video\/(\d+)/);
    return m ? { kind: "tiktok", id: m[1] } : { kind: "tiktok" };
  }
  if (host === "instagram.com" || host.endsWith(".instagram.com")) {
    // id = "p/SHORTCODE" | "reel/SHORTCODE" | "tv/SHORTCODE"
    const m = path.match(/\/(p|reel|tv)\/([A-Za-z0-9_-]+)/);
    return m
      ? { kind: "instagram", id: `${m[1]}/${m[2]}` }
      : { kind: "instagram" };
  }

  return { kind: "article" };
}

/**
 * Human title when the page blocks enrichment (login wall / 403).
 * Never returns the raw URL.
 */
export function readableFallbackTitle(raw: string): string {
  try {
    const u = new URL(raw);
    const host = u.hostname.replace(/^www\./, "").toLowerCase();
    const path = u.pathname;

    if (host === "instagram.com" || host.endsWith(".instagram.com")) {
      if (path.includes("/reel/")) return "Instagram reel";
      if (path.includes("/p/") || path.includes("/tv/")) return "Instagram post";
      return "Instagram";
    }

    if (host === "reddit.com" || host.endsWith(".reddit.com")) {
      const m = path.match(
        /\/r\/([^/]+)\/comments\/[^/]+\/([^/]+)/i,
      );
      if (m) {
        const sub = m[1];
        const words = m[2]
          .replace(/_/g, " ")
          .split(/-+/)
          .filter((w) => w.length > 1)
          .slice(0, 10)
          .join(" ");
        return words ? `r/${sub}: ${words}` : `r/${sub} post`;
      }
      const sub = path.match(/\/r\/([^/]+)/i);
      if (sub) return `r/${sub[1]} post`;
      return "Reddit post";
    }

    if (host === "tiktok.com" || host.endsWith(".tiktok.com")) {
      const handle = path.match(/@([^/]+)/)?.[1];
      return handle ? `TikTok · @${handle}` : "TikTok video";
    }

    if (host === "x.com" || host === "twitter.com" || host.endsWith(".twitter.com")) {
      const handle = path.match(/^\/([^/]+)\//)?.[1];
      if (handle && handle !== "i" && handle !== "intent") {
        return `Post by @${handle}`;
      }
      return "X post";
    }

    return host || "Link";
  } catch {
    return "Link";
  }
}

/** Favicon / apple-touch / site icon — never use as card hero media. */
export function isIconMediaUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    const path = u.pathname.toLowerCase();
    if (path.endsWith("favicon.ico")) return true;
    if (/\/favicon(\b|[-_.])/i.test(path)) return true;
    if (/apple-touch-icon/i.test(path)) return true;
    if (/\/arc\/arc\.png$/i.test(path)) return true; // paulgraham shortcut icon
    return false;
  } catch {
    return false;
  }
}

const PLAYER_ORIGIN = {
  youtube: "https://www.youtube-nocookie.com",
  vimeo: "https://player.vimeo.com",
  tiktok: "https://www.tiktok.com",
  reddit: "https://embed.reddit.com",
  instagram: "https://www.instagram.com",
} as const;

/** Build an allowlisted iframe src from a parsed id — never from a raw page URL or oEmbed HTML. */
export function allowlistedPlayerSrc(
  provider: PreviewEmbedProvider,
  id: string,
): string | null {
  if (!id) return null;

  if (provider === "youtube") {
    if (/[^a-zA-Z0-9_-]/.test(id)) return null;
    return `${PLAYER_ORIGIN.youtube}/embed/${encodeURIComponent(id)}?rel=0`;
  }
  if (provider === "vimeo") {
    if (!/^\d+$/.test(id)) return null;
    return `${PLAYER_ORIGIN.vimeo}/video/${id}`;
  }
  if (provider === "tiktok") {
    if (!/^\d+$/.test(id)) return null;
    // Same host path TikTok's own oEmbed html uses (not /embed/v2).
    return `${PLAYER_ORIGIN.tiktok}/player/v1/${id}`;
  }
  if (provider === "reddit") {
    // id = "subreddit/postId"
    const [sub, postId] = id.split("/");
    if (
      !sub ||
      !postId ||
      !/^[A-Za-z0-9_]+$/.test(sub) ||
      !/^[a-z0-9]+$/i.test(postId) ||
      id.split("/").length !== 2
    ) {
      return null;
    }
    return `${PLAYER_ORIGIN.reddit}/r/${encodeURIComponent(sub)}/comments/${encodeURIComponent(postId)}/`;
  }
  if (provider === "instagram") {
    // id = "p/SHORTCODE" | "reel/SHORTCODE" | "tv/SHORTCODE"
    const [kind, code] = id.split("/");
    if (
      !kind ||
      !code ||
      !["p", "reel", "tv"].includes(kind) ||
      !/^[A-Za-z0-9_-]+$/.test(code) ||
      id.split("/").length !== 2
    ) {
      return null;
    }
    return `${PLAYER_ORIGIN.instagram}/${kind}/${encodeURIComponent(code)}/embed/`;
  }
  return null;
}

export function isSocialEmbedProvider(
  provider: PreviewEmbedProvider | undefined,
): provider is "reddit" | "instagram" {
  return provider === "reddit" || provider === "instagram";
}
