import {
  json,
  optionsResponse,
  requireViewer,
  withCors,
} from "@/lib/api";
import { deleteItem, getItem } from "@/lib/items";

type Ctx = { params: Promise<{ id: string }> };

export async function OPTIONS(request: Request) {
  return optionsResponse(request);
}

export async function GET(request: Request, ctx: Ctx) {
  const identity = await requireViewer(request);
  if (identity instanceof Response) return withCors(request, identity);

  const { id } = await ctx.params;
  const item = await getItem(id);
  if (!item) return withCors(request, json({ error: "not_found" }, 404));
  return withCors(request, json({ item }));
}

export async function DELETE(request: Request, ctx: Ctx) {
  const identity = await requireViewer(request);
  if (identity instanceof Response) return withCors(request, identity);

  const { id } = await ctx.params;
  const ok = await deleteItem(id);
  if (!ok) return withCors(request, json({ error: "not_found" }, 404));
  return withCors(request, new Response(null, { status: 204 }));
}
