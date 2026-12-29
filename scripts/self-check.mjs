import assert from "node:assert/strict";
import { detectLinkKind, allowlistedPlayerSrc } from "../src/lib/link-kind.ts";
import { isBlockedIp, assertPublicHttpUrl } from "../src/lib/ssrf.ts";

// --- URL type detection ---
assert.equal(detectLinkKind("https://www.youtube.com/watch?v=dQw4w9WgXcQ").kind, "youtube");
assert.equal(detectLinkKind("https://www.youtube.com/watch?v=dQw4w9WgXcQ").id, "dQw4w9WgXcQ");
assert.equal(detectLinkKind("https://youtu.be/dQw4w9WgXcQ").kind, "youtube");
assert.equal(detectLinkKind("https://www.youtube.com/shorts/abc123XYZ00").kind, "youtube_short");
assert.equal(detectLinkKind("https://vimeo.com/123456789").kind, "vimeo");
assert.equal(detectLinkKind("https://x.com/user/status/1").kind, "x");
assert.equal(detectLinkKind("https://twitter.com/user/status/1").kind, "x");
assert.equal(detectLinkKind("https://www.reddit.com/r/test/comments/abc/title/").kind, "reddit");
assert.equal(detectLinkKind("https://www.tiktok.com/@u/video/7123456789012345678").kind, "tiktok");
assert.equal(detectLinkKind("https://www.instagram.com/p/AbCdEf/").kind, "instagram");
assert.equal(detectLinkKind("https://cdn.example.com/pic.jpg").kind, "direct_image");
assert.equal(detectLinkKind("https://cdn.example.com/clip.mp4").kind, "direct_video");
assert.equal(detectLinkKind("https://example.com/blog/post").kind, "article");

assert.ok(allowlistedPlayerSrc("youtube", "dQw4w9WgXcQ")?.includes("youtube-nocookie.com/embed/"));
assert.equal(allowlistedPlayerSrc("youtube", "bad id"), null);
assert.ok(allowlistedPlayerSrc("vimeo", "123")?.includes("player.vimeo.com/video/123"));
assert.equal(allowlistedPlayerSrc("vimeo", "abc"), null);

// --- SSRF address blocking ---
assert.equal(isBlockedIp("127.0.0.1"), true);
assert.equal(isBlockedIp("10.0.0.1"), true);
assert.equal(isBlockedIp("192.168.1.1"), true);
assert.equal(isBlockedIp("172.16.5.5"), true);
assert.equal(isBlockedIp("169.254.169.254"), true);
assert.equal(isBlockedIp("8.8.8.8"), false);
assert.equal(isBlockedIp("::1"), true);

assert.throws(() => assertPublicHttpUrl("ftp://example.com"), /blocked_protocol/);
assert.throws(() => assertPublicHttpUrl("http://localhost/x"), /blocked_hostname/);
assert.throws(() => assertPublicHttpUrl("http://127.0.0.1/"), /blocked_ip/);
assert.throws(() => assertPublicHttpUrl("http://169.254.169.254/latest"), /blocked_ip/);
assert.ok(assertPublicHttpUrl("https://example.com/a"));

console.log("self-check: ok");
