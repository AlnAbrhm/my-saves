/** Strip tags → plain text. Never returns markup. */
export function htmlToPlainText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/(p|div|br|li|h[1-6]|tr|section|article)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&mdash;/gi, "—")
    .replace(/&ndash;/gi, "–")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) =>
      String.fromCharCode(parseInt(h, 16)),
    )
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

const MONTH =
  /^(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}\b/i;

/** Drop a leading title / date line so the excerpt doesn't repeat the card title. */
export function stripLeadTitleAndDate(
  text: string,
  title: string | null,
): string {
  let t = text.trim();
  if (title) {
    const esc = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    t = t.replace(new RegExp(`^${esc}\\s*`, "i"), "").trim();
  }
  // bare "July 2023" (or similar) before the body
  t = t.replace(new RegExp(MONTH.source + "\\s*", "i"), "").trim();
  return t;
}

function looksLikeLoginWall(text: string, title: string | null): boolean {
  const blob = `${title ?? ""} ${text}`.toLowerCase();
  const signals = [
    "sign in",
    "log in",
    "log into",
    "create an account",
    "continue with google",
    "verify you are human",
    "enable javascript",
    "access denied",
    "captcha",
  ];
  const hits = signals.filter((s) => blob.includes(s)).length;
  return hits >= 2 || (hits >= 1 && text.length < 280);
}

/** Pull readable article text from HTML; null if empty or login-wall-ish. */
export function extractArticleText(
  html: string,
  title: string | null,
): { text: string; excerpt: string } | null {
  const article =
    html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1] ||
    html.match(
      /<main\b[^>]*>([\s\S]*?)<\/main>/i,
    )?.[1] ||
    html.match(
      /<(div|section)[^>]*(class|id)=["'][^"']*(article|post-content|entry-content|story-body)[^"']*["'][^>]*>([\s\S]*?)<\/\1>/i,
    )?.[3] ||
    null;

  const chunks: string[] = [];
  const source = article || html;
  const pRe = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
  let m: RegExpExecArray | null;
  while ((m = pRe.exec(source)) && chunks.length < 40) {
    const t = htmlToPlainText(m[1]);
    if (t.length >= 40) chunks.push(t);
  }

  let text = chunks.join("\n\n").trim();
  if (text.length < 80 && article) {
    text = htmlToPlainText(article);
  }
  // Last resort: concatenate all paragraph-ish text from the page
  if (text.length < 80) {
    text = htmlToPlainText(
      (html.match(/<body[\s\S]*<\/body>/i)?.[0] || html).slice(0, 120_000),
    );
  }
  if (text.length < 80) return null;
  if (looksLikeLoginWall(text.slice(0, 500), title)) return null;

  text = stripLeadTitleAndDate(text, title).slice(0, 20_000);
  if (text.length < 40) return null;
  const excerpt =
    text.slice(0, 280).replace(/\s+\S*$/, "") + (text.length > 280 ? "…" : "");
  return { text, excerpt };
}
