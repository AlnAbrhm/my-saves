import { randomUUID } from "node:crypto";
import { classifyItem } from "./classify";
import { sql } from "./db";
import { fetchPageMeta } from "./metadata";
import type {
  Category,
  ContentType,
  CreateItemInput,
  Item,
  ItemSource,
  Tag,
} from "./types";
import { canonicalizeUrl, slugify } from "./url";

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
  created_at: string | Date;
  updated_at: string | Date;
};

function asIso(v: string | Date): string {
  return v instanceof Date ? v.toISOString() : String(v);
}

function parseMeta(raw: ItemRow["raw_meta"]): Record<string, unknown> {
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return raw ?? {};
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
    raw_meta: parseMeta(r.raw_meta),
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
  category?: string;
  tag?: string;
  limit?: number;
}): Promise<Item[]> {
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 200);
  const params: unknown[] = [];
  const where: string[] = [];

  if (opts.q?.trim()) {
    params.push(`%${opts.q.trim()}%`);
    const i = params.length;
    where.push(
      `(coalesce(items.title,'') ilike $${i} or coalesce(items.description,'') ilike $${i} or coalesce(items.note,'') ilike $${i} or coalesce(items.url,'') ilike $${i} or exists (
        select 1 from item_tags it join tags t on t.id = it.tag_id
        where it.item_id = items.id and t.name ilike $${i}
      ))`,
    );
  }
  if (opts.type) {
    params.push(opts.type);
    where.push(`items.content_type = $${params.length}`);
  }
  if (opts.category) {
    params.push(opts.category);
    where.push(
      `exists (select 1 from item_categories ic join categories c on c.id = ic.category_id where ic.item_id = items.id and c.slug = $${params.length})`,
    );
  }
  if (opts.tag) {
    params.push(opts.tag);
    where.push(
      `exists (select 1 from item_tags it join tags t on t.id = it.tag_id where it.item_id = items.id and t.slug = $${params.length})`,
    );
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

async function upsertTag(name: string): Promise<string> {
  const slug = slugify(name);
  const existing = await sql<{ id: string }>(
    `select id from tags where slug = $1`,
    [slug],
  );
  if (existing[0]) return existing[0].id;
  const id = `tag_${randomUUID().slice(0, 8)}`;
  await sql(`insert into tags (id, name, slug) values ($1, $2, $3)`, [
    id,
    name.trim() || slug,
    slug,
  ]);
  return id;
}

async function applyClassify(
  itemId: string,
  classified: Awaited<ReturnType<typeof classifyItem>>,
): Promise<void> {
  const cat = await sql<{ id: string }>(
    `select id from categories where slug = $1`,
    [classified.category_slug],
  );
  const categoryId = cat[0]?.id ?? "cat_uncategorized";
  await sql(`delete from item_categories where item_id = $1`, [itemId]);
  await sql(
    `insert into item_categories (item_id, category_id) values ($1, $2) on conflict do nothing`,
    [itemId, categoryId],
  );
  await sql(`delete from item_tags where item_id = $1`, [itemId]);
  for (const tagName of classified.tags) {
    const tagId = await upsertTag(tagName);
    await sql(
      `insert into item_tags (item_id, tag_id) values ($1, $2) on conflict do nothing`,
      [itemId, tagId],
    );
  }
  await sql(
    `update items set
      content_type = $2,
      status = 'ready',
      description = coalesce(nullif(description, ''), $3),
      raw_meta = coalesce(raw_meta, '{}'::jsonb) || $4::jsonb,
      updated_at = now()
     where id = $1`,
    [
      itemId,
      classified.content_type,
      classified.summary,
      JSON.stringify({ classify: classified }),
    ],
  );
}

export type CreateItemResult = {
  item: Item;
  duplicate: boolean;
};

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
      const items = await attachRelations(existing);
      return { item: items[0]!, duplicate: true };
    }
  }

  // Enrich links with OG metadata (never blocks save)
  let rawMeta: Record<string, unknown> = {};
  if (content_type === "link" && canonical) {
    const meta = await fetchPageMeta(canonical);
    rawMeta = { og: meta };
    title = title || meta.title;
    description = description || meta.description;
    image_url = image_url || meta.image_url;
  }

  if (content_type === "image" && !title) {
    title = "Image";
  }
  if (content_type === "note" && !title) {
    title = (note ?? "Note").slice(0, 80);
  }

  const id = randomUUID();
  await sql(
    `insert into items (
      id, url, canonical_url, title, note, description, image_url,
      content_type, source, status, raw_meta
    ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending',$10::jsonb)`,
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
    ],
  );

  // Classify — never block; mock when no key / on failure
  try {
    const classified = await classifyItem({
      title,
      description,
      url: canonical ?? url,
      note,
      content_type,
    });
    await applyClassify(id, classified);
  } catch {
    await sql(
      `update items set status = 'ready', updated_at = now() where id = $1`,
      [id],
    );
    await sql(
      `insert into item_categories (item_id, category_id) values ($1, 'cat_uncategorized') on conflict do nothing`,
      [id],
    );
  }

  const item = await getItem(id);
  if (!item) throw new Error("failed to load created item");
  return { item, duplicate: false };
}

export async function retryClassify(id: string): Promise<Item | null> {
  const item = await getItem(id);
  if (!item) return null;
  try {
    const classified = await classifyItem({
      title: item.title,
      description: item.description,
      url: item.canonical_url ?? item.url,
      note: item.note,
      content_type: item.content_type,
    });
    await applyClassify(id, classified);
  } catch {
    await sql(
      `update items set status = 'failed', updated_at = now() where id = $1`,
      [id],
    );
  }
  return getItem(id);
}

export async function listCategories(): Promise<Category[]> {
  return sql<Category>(
    `select id, name, slug, color from categories order by name`,
  );
}
