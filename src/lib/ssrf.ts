import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const FETCH_TIMEOUT_MS = 10_000;
const MAX_BYTES = 1_500_000;
const MAX_REDIRECTS = 5;

function ipv4Octets(ip: string): number[] | null {
  const parts = ip.split(".").map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return parts;
}

/** True when the IP must not be fetched (loopback, private, link-local, metadata). */
export function isBlockedIp(ip: string): boolean {
  const v4 = ipv4Octets(ip);
  if (v4) {
    const [a, b] = v4;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  const lower = ip.toLowerCase();
  if (lower === "::1" || lower === "::") return true;
  if (lower.startsWith("fc") || lower.startsWith("fd")) return true; // ULA
  if (lower.startsWith("fe80")) return true; // link-local
  if (lower.startsWith("ff")) return true; // multicast
  // IPv4-mapped
  if (lower.startsWith(":ffff:")) {
    const mapped = lower.slice(":ffff:".length);
    if (isIP(mapped) === 4) return isBlockedIp(mapped);
  }
  return false;
}

export function assertPublicHttpUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("invalid_url");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw new Error("blocked_protocol");
  }
  if (u.username || u.password) throw new Error("blocked_userinfo");
  const host = u.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host === "metadata.google.internal"
  ) {
    throw new Error("blocked_hostname");
  }
  if (isIP(host) && isBlockedIp(host)) throw new Error("blocked_ip");
  return u;
}

async function assertResolvedPublic(hostname: string): Promise<void> {
  if (isIP(hostname)) {
    if (isBlockedIp(hostname)) throw new Error("blocked_ip");
    return;
  }
  const records = await lookup(hostname, { all: true, verbatim: true });
  if (records.length === 0) throw new Error("dns_empty");
  for (const r of records) {
    if (isBlockedIp(r.address)) throw new Error("blocked_ip");
  }
}

export type SafeFetchResult = {
  url: string;
  status: number;
  headers: Headers;
  body: Buffer;
  contentType: string;
};

/**
 * http(s) fetch with DNS/IP checks before each hop, redirect re-validation,
 * timeout, and response size cap. Does not follow to private addresses.
 */
export async function safeFetch(
  rawUrl: string,
  init: { method?: string; accept?: string; maxBytes?: number } = {},
): Promise<SafeFetchResult> {
  const maxBytes = init.maxBytes ?? MAX_BYTES;
  let current = assertPublicHttpUrl(rawUrl).toString();

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const u = assertPublicHttpUrl(current);
    await assertResolvedPublic(u.hostname);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(current, {
        method: init.method ?? "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "user-agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
          accept:
            init.accept ??
            "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
          "accept-language": "en-US,en;q=0.9",
        },
      });

      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const loc = res.headers.get("location");
        if (!loc) throw new Error("redirect_missing");
        current = new URL(loc, current).toString();
        continue;
      }

      const contentType = res.headers.get("content-type") ?? "";
      if (init.method === "HEAD") {
        return {
          url: current,
          status: res.status,
          headers: res.headers,
          body: Buffer.alloc(0),
          contentType,
        };
      }

      const reader = res.body?.getReader();
      if (!reader) {
        const ab = Buffer.from(await res.arrayBuffer());
        return {
          url: current,
          status: res.status,
          headers: res.headers,
          body: ab.length > maxBytes ? ab.subarray(0, maxBytes) : ab,
          contentType,
        };
      }

      const chunks: Buffer[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          // Keep the prefix (OG tags live in <head>) instead of failing the whole fetch.
          // shortcut: truncates mid-chunk; bump maxBytes if a caller needs the full body.
          chunks.push(Buffer.from(value.subarray(0, Math.max(0, maxBytes - (total - value.byteLength)))));
          reader.cancel().catch(() => undefined);
          break;
        }
        chunks.push(Buffer.from(value));
      }
      return {
        url: current,
        status: res.status,
        headers: res.headers,
        body: Buffer.concat(chunks),
        contentType,
      };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error("too_many_redirects");
}
