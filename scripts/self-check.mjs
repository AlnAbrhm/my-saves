import assert from "node:assert/strict";
import {
  detectLinkKind,
  allowlistedPlayerSrc,
  readableFallbackTitle,
  isIconMediaUrl,
} from "../src/lib/link-kind.ts";
import { isBlockedIp, assertPublicHttpUrl } from "../src/lib/ssrf.ts";
import { stripLeadTitleAndDate } from "../src/lib/extract-text.ts";

// --- URL type detection ---
assert.equal(detectLinkKind("https://www.youtube.com/watch?v=dQw4w9WgXcQ").kind, "youtube");
assert.equal(detectLinkKind("https://www.youtube.com/watch?v=dQw4w9WgXcQ").id, "dQw4w9WgXcQ");
assert.equal(detectLinkKind("https://youtu.be/dQw4w9WgXcQ").kind, "youtube");
assert.equal(detectLinkKind("https://www.youtube.com/shorts/abc123XYZ00").kind, "youtube_short");
assert.equal(detectLinkKind("https://vimeo.com/123456789").kind, "vimeo");
assert.equal(detectLinkKind("https://x.com/user/status/1").kind, "x");
assert.equal(detectLinkKind("https://twitter.com/user/status/1").kind, "x");
assert.equal(detectLinkKind("https://www.reddit.com/r/test/comments/abc123/title/").kind, "reddit");
assert.equal(
  detectLinkKind("https://www.reddit.com/r/test/comments/abc123/title/").id,
  "test/abc123",
);
assert.equal(detectLinkKind("https://www.tiktok.com/@u/video/7123456789012345678").kind, "tiktok");
assert.equal(detectLinkKind("https://www.instagram.com/p/AbCdEf12/").kind, "instagram");
assert.equal(detectLinkKind("https://www.instagram.com/p/AbCdEf12/").id, "p/AbCdEf12");
assert.equal(detectLinkKind("https://www.instagram.com/reel/XyZ_99/").id, "reel/XyZ_99");
assert.equal(detectLinkKind("https://cdn.example.com/pic.jpg").kind, "direct_image");
assert.equal(detectLinkKind("https://cdn.example.com/clip.mp4").kind, "direct_video");
assert.equal(detectLinkKind("https://example.com/blog/post").kind, "article");

assert.ok(allowlistedPlayerSrc("youtube", "dQw4w9WgXcQ")?.includes("youtube-nocookie.com/embed/"));
assert.equal(allowlistedPlayerSrc("youtube", "bad id"), null);
assert.ok(allowlistedPlayerSrc("vimeo", "123")?.includes("player.vimeo.com/video/123"));
assert.equal(allowlistedPlayerSrc("vimeo", "abc"), null);
assert.equal(
  allowlistedPlayerSrc("tiktok", "7123456789012345678"),
  "https://www.tiktok.com/player/v1/7123456789012345678",
);
assert.equal(
  allowlistedPlayerSrc("reddit", "IAmA/2wwdgo"),
  "https://embed.reddit.com/r/IAmA/comments/2wwdgo/",
);
assert.equal(allowlistedPlayerSrc("reddit", "bad id"), null);
assert.equal(allowlistedPlayerSrc("reddit", "https://reddit.com/r/x"), null);
assert.equal(
  allowlistedPlayerSrc("instagram", "p/CsK8y0oP9xq"),
  "https://www.instagram.com/p/CsK8y0oP9xq/embed/",
);
assert.equal(
  allowlistedPlayerSrc("instagram", "reel/AbCd123"),
  "https://www.instagram.com/reel/AbCd123/embed/",
);
assert.equal(allowlistedPlayerSrc("instagram", "p/bad code"), null);

assert.equal(
  readableFallbackTitle("https://www.instagram.com/p/CsK8y0oP9xq/"),
  "Instagram post",
);
assert.equal(
  readableFallbackTitle(
    "https://www.reddit.com/r/explainlikeimfive/comments/1h8xv9q/eli5_how_do_airplanes_fly/",
  ),
  "r/explainlikeimfive: eli5 how do airplanes fly",
);
assert.equal(
  readableFallbackTitle("https://www.tiktok.com/@scout2015/video/6718339390084304133"),
  "TikTok · @scout2015",
);
assert.equal(isIconMediaUrl("https://www.reddit.com/favicon.ico"), true);
assert.equal(isIconMediaUrl("http://ycombinator.com/arc/arc.png"), true);
assert.equal(isIconMediaUrl("https://i.ytimg.com/vi/x/hqdefault.jpg"), false);
assert.match(
  stripLeadTitleAndDate(
    "July 2023\n\nIf you collected lists of techniques",
    "How to Do Great Work",
  ),
  /^If you collected/,
);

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
