export type PreviewKind = "video" | "social" | "article" | "media" | "og";

export type PreviewEmbedProvider =
  | "youtube"
  | "vimeo"
  | "tiktok"
  | "reddit"
  | "instagram";

export type PreviewData = {
  kind: PreviewKind;
  /** Full readable / post text (plain). */
  text?: string | null;
  /** Short card excerpt. */
  excerpt?: string | null;
  author?: string | null;
  author_url?: string | null;
  /** Direct or social media URL (image/video/audio file or CDN). */
  media_url?: string | null;
  media_type?: "image" | "video" | "audio" | null;
  /**
   * Allowlisted player/post embed — never store third-party HTML.
   * reddit id: `subreddit/postId`; instagram id: `p/shortcode` or `reel/shortcode`.
   */
  embed?: {
    provider: PreviewEmbedProvider;
    id: string;
    thumbnail_url?: string | null;
  } | null;
  site_name?: string | null;
  /** Small site icon for compact fallback cards — never stretched as hero media. */
  favicon_url?: string | null;
  /** Why we fell back to OG when kind is og (debug / report). */
  fallback_reason?: string | null;
};

export type LinkKind =
  | "youtube"
  | "youtube_short"
  | "vimeo"
  | "x"
  | "reddit"
  | "tiktok"
  | "instagram"
  | "direct_image"
  | "direct_video"
  | "direct_audio"
  | "article";
