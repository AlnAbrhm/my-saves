import { randomUUID } from "node:crypto";
import { sql } from "./db";
import { enrichLinkContents } from "./enrich";
import type { PreviewData } from "./preview-types";
import type {
  Category,
  ContentType,
  CreateItemInput,
  Item,
  ItemSource,
  Tag,
} from "./types";
import { canonicalizeUrl } from "./url";

type ItemRow = {
  id: string;
  url: string | null;
  canonical_url: string | null;
  title: string | null;
  note: string | null;
  description: string | null;
  image_url: string | null;
  content_type: ContentType;
  source: ItemSource;
  status: "pending" | "ready" | "failed";
  raw_meta: Record<string, unknown> | string;
  preview_data?: PreviewData | Record<string, unknown> | string | null;
  created_at: string | Date;
  updated_at: string | Date;
};

function asIso(v: string | Date): string {
  return v instanceof Date ? v.toISOString() : String(v);
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (raw == null) return fallback;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  return raw as T;
}

async function attachRelations(rows: ItemRow[]): Promise<Item[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const placeholders = ids.map((_, i) => `$${i + 1}`).join(", ");
  const cats = await sql<{
    item_id: string;
    id: string;
    name: string;
    slug: string;
    color: string | null;
  }>(
    `select ic.item_id, c.id, c.name, c.slug, c.color
     from item_categories ic
     join categories c on c.id = ic.category_id
     where ic.item_id in (${placeholders})`,
    ids,
  );
  const tags = await sql<{
    item_id: string;
    id: string;
    name: string;
    slug: string;
  }>(
    `select it.item_id, t.id, t.name, t.slug
     from item_tags it
     join tags t on t.id = it.tag_id
     where it.item_id in (${placeholders})`,
    ids,
  );
  const catsBy = new Map<string, Category[]>();
  for (const c of cats) {
    const list = catsBy.get(c.item_id) ?? [];
    list.push({ id: c.id, name: c.name, slug: c.slug, color: c.color });
    catsBy.set(c.item_id, list);
  }
  const tagsBy = new Map<string, Tag[]>();
  for (const t of tags) {
    const list = tagsBy.get(t.item_id) ?? [];
    list.push({ id: t.id, name: t.name, slug: t.slug });
    tagsBy.set(t.item_id, list);
  }
  return rows.map((r) => ({
    id: r.id,
    url: r.url,
    canonical_url: r.canonical_url,
    title: r.title,
    note: r.note,
    description: r.description,
    image_url: r.image_url,
    content_type: r.content_type,
    source: r.source,
    status: r.status,
    raw_meta: parseJson(r.raw_meta, {}),
    preview_data: parseJson(r.preview_data, {}),
    created_at: asIso(r.created_at),
    updated_at: asIso(r.updated_at),
    categories: catsBy.get(r.id) ?? [],
    tags: tagsBy.get(r.id) ?? [],
  }));
}

export async function getItem(id: string): Promise<Item | null> {
  const rows = await sql<ItemRow>(`select * from items where id = $1`, [id]);
  const items = await attachRelations(rows);
  return items[0] ?? null;
}

export async function listItems(opts: {
  q?: string;
  type?: ContentType | "";
  limit?: number;
}): Promise<Item[]> {
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 200);
  const params: unknown[] = [];
  const where: string[] = [];

  if (opts.q?.trim()) {
    params.push(`%${opts.q.trim()}%`);
    const i = params.length;
    where.push(
      `(coalesce(items.title,'') ilike $${i}
        or coalesce(items.description,'') ilike $${i}
        or coalesce(items.note,'') ilike $${i}
        or coalesce(items.url,'') ilike $${i}
        or coalesce(items.preview_data->>'text','') ilike $${i}
        or coalesce(items.preview_data->>'excerpt','') ilike $${i}
        or exists (
          select 1 from item_tags it join tags t on t.id = it.tag_id
          where it.item_id = items.id and t.name ilike $${i}
        ))`,
    );
  }
  if (opts.type) {
    params.push(opts.type);
    where.push(`items.content_type = $${params.length}`);
  }

  params.push(limit);
  const sqlText = `
    select items.* from items
    ${where.length ? `where ${where.join(" and ")}` : ""}
    order by items.created_at desc
    limit $${params.length}
  `;
  const rows = await sql<ItemRow>(sqlText, params);
  return attachRelations(rows);
}

export async function deleteItem(id: string): Promise<boolean> {
  const rows = await sql<{ id: string }>(
    `delete from items where id = $1 returning id`,
    [id],
  );
  return rows.length > 0;
}

export type CreateItemResult = {
  item: Item;
  duplicate: boolean;
};

function needsContentBackfill(row: ItemRow): boolean {
  const preview = parseJson<PreviewData | Record<string, never>>(
    row.preview_data,
    {},
  );
  return !preview || !("kind" in preview) || !preview.kind;
}

export async function createItem(
  input: CreateItemInput,
): Promise<CreateItemResult> {
  const source: ItemSource = input.source ?? "web";
  let content_type: ContentType = input.content_type ?? "link";
  let url = input.url?.trim() || null;
  let title = input.title?.trim() || null;
  let note = input.note?.trim() || input.selection?.trim() || null;
  let description = input.description?.trim() || null;
  let image_url = input.image_url?.trim() || null;

  if (content_type === "note" && !note && title) {
    note = title;
  }
  if (content_type === "image" && image_url && !url) {
    url = image_url;
  }

  const canonical =
    content_type === "note" ? null : url ? canonicalizeUrl(url) : null;

  if (canonical) {
    const existing = await sql<ItemRow>(
      `select * from items where canonical_url = $1`,
      [canonical],
    );
    if (existing[0]) {
      if (
        (content_type === "link" || content_type === "image") &&
        needsContentBackfill(existing[0])
      ) {
        const enriched = await applyLinkEnrichment(existing[0].id, canonical);
        if (enriched) return { item: enriched, duplicate: true };
      }
      const items = await attachRelations(existing);
      return { item: items[0]!, duplicate: true };
    }
  }

  let preview: PreviewData | Record<string, never> = {};
  let rawMeta: Record<string, unknown> = {};

  if ((content_type === "link" || content_type === "image") && canonical) {
    try {
      const enriched = await enrichLinkContents(canonical);
      preview = enriched.preview;
      title = title || enriched.title;
      description = description || enriched.description;
      image_url = image_url || enriched.image_url;
      rawMeta = { og: { from: "enrich" } };
      if (enriched.preview.kind === "media" && enriched.preview.media_type === "image") {
        content_type = "image";
      }
    } catch {
      preview = { kind: "og", fallback_reason: "enrich_failed" };
    }
  }

  if (content_type === "image" && !title) title = "Image";
  if (content_type === "note" && !title) {
    title = (note ?? "Note").slice(0, 80);
  }

  const id = randomUUID();
  await sql(
    `insert into items (
      id, url, canonical_url, title, note, description, image_url,
      content_type, source, status, raw_meta, preview_data
    ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'ready',$10::jsonb,$11::jsonb)`,
    [
      id,
      url,
      canonical,
      title,
      note,
      description,
      image_url,
      content_type,
      source,
      JSON.stringify(rawMeta),
      JSON.stringify(preview),
    ],
  );

  const item = await getItem(id);
  if (!item) throw new Error("failed to load created item");
  return { item, duplicate: false };
}

async function applyLinkEnrichment(
  id: string,
  pageUrl: string,
  opts: { overwrite?: boolean } = {},
): Promise<Item | null> {
  const enriched = await enrichLinkContents(pageUrl);
  if (opts.overwrite) {
    await sql(
      `update items set
        title = $2,
        description = $3,
        image_url = $4,
        preview_data = $5::jsonb,
        updated_at = now()
       where id = $1`,
      [
        id,
        enriched.title,
        enriched.description,
        enriched.image_url,
        JSON.stringify(enriched.preview),
      ],
    );
  } else {
    await sql(
      `update items set
        title = coalesce(nullif(title, ''), $2),
        description = coalesce(nullif(description, ''), $3),
        image_url = coalesce($4, image_url),
        preview_data = $5::jsonb,
        updated_at = now()
       where id = $1`,
      [
        id,
        enriched.title,
        enriched.description,
        enriched.image_url,
        JSON.stringify(enriched.preview),
      ],
    );
  }
  return getItem(id);
}

/** Re-fetch link contents for an existing item (backfill older saves). */
export async function refreshItemPreview(id: string): Promise<Item | null> {
  const item = await getItem(id);
  if (!item) return null;
  const pageUrl = item.canonical_url || item.url;
  if (!pageUrl || item.content_type === "note") return item;
  const enriched = await applyLinkEnrichment(id, pageUrl, { overwrite: true });
  return enriched ?? item;
}
