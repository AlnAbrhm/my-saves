import assert from "node:assert/strict";

// Lightweight assert check for URL canonicalization (no Next runtime).
function canonicalizeUrl(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const withProto = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const u = new URL(withProto);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    u.hash = "";
    u.hostname = u.hostname.toLowerCase();
    if (u.pathname.length > 1 && u.pathname.endsWith("/")) {
      u.pathname = u.pathname.slice(0, -1);
    }
    if (
      (u.protocol === "https:" && u.port === "443") ||
      (u.protocol === "http:" && u.port === "80")
    ) {
      u.port = "";
    }
    return u.toString();
  } catch {
    return null;
  }
}

assert.equal(
  canonicalizeUrl("HTTPS://Example.com/path/#hash"),
  "https://example.com/path",
);
assert.equal(canonicalizeUrl("example.com"), "https://example.com/");
assert.equal(canonicalizeUrl("ftp://x"), null);
console.log("self-check: ok");
