import { sql } from "@/lib/db";

export async function GET() {
  try {
    await sql("select 1 as ok");
    const mode =
      (process.env.DATABASE_URL?.trim() ?? "") !== "" ? "postgres" : "pglite";
    return Response.json(
      { ok: true, database: mode },
      {
        headers: { "cache-control": "private, no-store" },
      },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    return Response.json(
      { ok: false, database: "error", error: message },
      {
        status: 503,
        headers: { "cache-control": "private, no-store" },
      },
    );
  }
}
