import {
  json,
  optionsResponse,
  requireViewer,
  withCors,
} from "@/lib/api";
import { createItem, listCategories, listItems } from "@/lib/items";
import type { ContentType, CreateItemInput } from "@/lib/types";

export async function OPTIONS(request: Request) {
  return optionsResponse(request);
}

export async function GET(request: Request) {
  const identity = await requireViewer(request);
  if (identity instanceof Response) return withCors(request, identity);

  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q") ?? undefined;
  const type = (searchParams.get("type") ?? "") as ContentType | "";
  const category = searchParams.get("category") ?? undefined;
  const tag = searchParams.get("tag") ?? undefined;
  const include = searchParams.get("include");

  const items = await listItems({
    q,
    type: type || undefined,
    category,
    tag,
  });

  if (include === "meta") {
    const categories = await listCategories();
    return withCors(request, json({ items, categories }));
  }
  return withCors(request, json({ items }));
}

export async function POST(request: Request) {
  const identity = await requireViewer(request);
  if (identity instanceof Response) return withCors(request, identity);

  let body: CreateItemInput;
  try {
    body = (await request.json()) as CreateItemInput;
  } catch {
    return withCors(request, json({ error: "invalid_json" }, 400));
  }

  const content_type = body.content_type ?? "link";
  if (!["link", "image", "note", "pdf", "other"].includes(content_type)) {
    return withCors(request, json({ error: "invalid_content_type" }, 400));
  }
  if (content_type === "link" && !body.url?.trim()) {
    return withCors(request, json({ error: "url_required" }, 400));
  }
  if (content_type === "image" && !body.image_url?.trim() && !body.url?.trim()) {
    return withCors(request, json({ error: "image_url_required" }, 400));
  }
  if (
    content_type === "note" &&
    !body.note?.trim() &&
    !body.selection?.trim() &&
    !body.title?.trim()
  ) {
    return withCors(request, json({ error: "note_required" }, 400));
  }

  try {
    const result = await createItem({
      ...body,
      content_type,
      source: body.source ?? "web",
    });
    return withCors(
      request,
      json(
        { item: result.item, duplicate: result.duplicate },
        result.duplicate ? 200 : 201,
      ),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "save_failed";
    return withCors(request, json({ error: message }, 500));
  }
}
