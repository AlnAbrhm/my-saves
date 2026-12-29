import type { PreviewData } from "./preview-types";

export type ContentType = "link" | "image" | "note" | "pdf" | "other";
export type ItemSource = "extension" | "web" | "other";
export type ItemStatus = "pending" | "ready" | "failed";

export type Category = {
  id: string;
  name: string;
  slug: string;
  color: string | null;
};

export type Tag = {
  id: string;
  name: string;
  slug: string;
};

export type Item = {
  id: string;
  url: string | null;
  canonical_url: string | null;
  title: string | null;
  note: string | null;
  description: string | null;
  image_url: string | null;
  content_type: ContentType;
  source: ItemSource;
  status: ItemStatus;
  raw_meta: Record<string, unknown>;
  preview_data: PreviewData | Record<string, never>;
  created_at: string;
  updated_at: string;
  categories: Category[];
  tags: Tag[];
};

export type CreateItemInput = {
  url?: string | null;
  title?: string | null;
  note?: string | null;
  description?: string | null;
  image_url?: string | null;
  content_type?: ContentType;
  source?: ItemSource;
  selection?: string | null;
};
