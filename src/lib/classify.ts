import type { ContentType } from "./types";
import { slugify } from "./url";

export type ClassifyResult = {
  category_slug: string;
  tags: string[];
  content_type: ContentType;
  summary: string | null;
  provider: "openai" | "anthropic" | "mock";
};

const TAXONOMY = [
  "design",
  "code",
  "reading",
  "shopping",
  "media",
  "reference",
  "personal",
  "uncategorized",
] as const;

function heuristicTags(input: {
  title?: string | null;
  url?: string | null;
  note?: string | null;
  content_type: ContentType;
}): string[] {
  const blob = `${input.title ?? ""} ${input.url ?? ""} ${input.note ?? ""}`.toLowerCase();
  const tags = new Set<string>();
  if (input.content_type === "image") tags.add("image");
  if (input.content_type === "note") tags.add("note");
  if (/\b(github|gitlab|stackoverflow|npm)\b/.test(blob)) tags.add("dev");
  if (/\b(figma|dribbble|behance)\b/.test(blob)) tags.add("design");
  if (/\b(youtube|vimeo|spotify)\b/.test(blob)) tags.add("media");
  if (/\b(amazon|ebay|etsy)\b/.test(blob)) tags.add("shopping");
  if (/\b(docs?|wiki|mdn|reference)\b/.test(blob)) tags.add("docs");
  return [...tags].slice(0, 6);
}

function heuristicCategory(input: {
  title?: string | null;
  url?: string | null;
  content_type: ContentType;
}): string {
  const blob = `${input.title ?? ""} ${input.url ?? ""}`.toLowerCase();
  if (/\b(github|gitlab|npm|stackoverflow|code)\b/.test(blob)) return "code";
  if (/\b(figma|dribbble|behance|design)\b/.test(blob)) return "design";
  if (/\b(youtube|vimeo|spotify|netflix)\b/.test(blob)) return "media";
  if (/\b(amazon|ebay|etsy|shop)\b/.test(blob)) return "shopping";
  if (/\b(medium|substack|article|blog|book)\b/.test(blob)) return "reading";
  if (input.content_type === "note") return "personal";
  return "uncategorized";
}

/** Mock classify when no LLM key. Always succeeds. */
export function mockClassify(input: {
  title?: string | null;
  description?: string | null;
  url?: string | null;
  note?: string | null;
  content_type: ContentType;
}): ClassifyResult {
  const category_slug = heuristicCategory(input);
  const tags = heuristicTags(input);
  if (tags.length < 3) {
    for (const t of ["saved", "inbox", category_slug]) {
      if (tags.length >= 5) break;
      if (!tags.includes(t)) tags.push(t);
    }
  }
  return {
    category_slug: TAXONOMY.includes(category_slug as (typeof TAXONOMY)[number])
      ? category_slug
      : "uncategorized",
    tags: tags.map((t) => slugify(t)).filter(Boolean).slice(0, 8),
    content_type: input.content_type,
    summary: input.description?.slice(0, 280) || input.title || null,
    provider: "mock",
  };
}

/**
 * Classify with LLM when a key is bound; otherwise mock.
 * Never throws — falls back to mock on any failure.
 */
export async function classifyItem(input: {
  title?: string | null;
  description?: string | null;
  url?: string | null;
  note?: string | null;
  content_type: ContentType;
}): Promise<ClassifyResult> {
  const openai = process.env.OPENAI_API_KEY?.trim() ?? "";
  const anthropic = process.env.ANTHROPIC_API_KEY?.trim() ?? "";
  if (!openai && !anthropic) return mockClassify(input);

  try {
    if (openai) {
      const result = await classifyOpenAI(input, openai);
      if (result) return result;
    } else if (anthropic) {
      const result = await classifyAnthropic(input, anthropic);
      if (result) return result;
    }
  } catch {
    // fall through to mock
  }
  return mockClassify(input);
}

async function classifyOpenAI(
  input: Parameters<typeof mockClassify>[0],
  key: string,
): Promise<ClassifyResult | null> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `Classify a saved item. Return JSON: {"category_slug": one of ${JSON.stringify(TAXONOMY)}, "tags": string[3-8], "content_type": "link"|"image"|"note"|"pdf"|"other", "summary": short string}`,
        },
        {
          role: "user",
          content: JSON.stringify({
            title: input.title,
            description: input.description,
            url: input.url,
            note: input.note,
            content_type: input.content_type,
          }),
        },
      ],
    }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const raw = data.choices?.[0]?.message?.content;
  if (!raw) return null;
  return parseClassifyJson(raw, input.content_type, "openai");
}

async function classifyAnthropic(
  input: Parameters<typeof mockClassify>[0],
  key: string,
): Promise<ClassifyResult | null> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: "claude-3-5-haiku-latest",
      max_tokens: 400,
      messages: [
        {
          role: "user",
          content: `Classify this saved item. Return only JSON: {"category_slug": one of ${JSON.stringify(TAXONOMY)}, "tags": string[3-8], "content_type": "link"|"image"|"note"|"pdf"|"other", "summary": short string}\n\n${JSON.stringify(input)}`,
        },
      ],
    }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    content?: { type: string; text?: string }[];
  };
  const raw = data.content?.find((c) => c.type === "text")?.text;
  if (!raw) return null;
  return parseClassifyJson(raw, input.content_type, "anthropic");
}

function parseClassifyJson(
  raw: string,
  fallbackType: ContentType,
  provider: "openai" | "anthropic",
): ClassifyResult | null {
  try {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start < 0 || end < 0) return null;
    const parsed = JSON.parse(raw.slice(start, end + 1)) as {
      category_slug?: string;
      tags?: string[];
      content_type?: ContentType;
      summary?: string;
    };
    const slug = (parsed.category_slug ?? "uncategorized").toLowerCase();
    return {
      category_slug: TAXONOMY.includes(slug as (typeof TAXONOMY)[number])
        ? slug
        : "uncategorized",
      tags: (parsed.tags ?? [])
        .map((t) => slugify(String(t)))
        .filter(Boolean)
        .slice(0, 8),
      content_type: parsed.content_type ?? fallbackType,
      summary: parsed.summary?.slice(0, 280) ?? null,
      provider,
    };
  } catch {
    return null;
  }
}
