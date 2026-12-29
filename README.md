# my-saves

Allan Abraham’s **private** personal second brain — save without filing, browse by recognition.

Cursor-hosted **private** app only (never public or team). No multi-user, sharing, invites, or collaboration.

## Stack

- Next.js App Router + TypeScript
- Postgres via `cursor-app.json` (`DATABASE_URL` on publish; PGlite locally)
- Cursor identity for the signed-in viewer (no custom login)
- Chromium MV3 extension for one-click capture

## Phase 1 (current)

- Library with paste-URL save, search, type/category filters, masonry cards, detail drawer
- Items API: create / list / get / delete; dedupe by `canonical_url`
- Link contents fetched at save time (video click-to-play, social text, article readable text, direct media). OG/favicon fallback when blocked. SSRF-safe fetch. No auto-categorize.
- Extension: options (API base + key), toolbar page save, context-menu image & selection

**Deferred:** Spaces (saved filters) — polish pass; PDF save — Phase 2.

## Local development

```bash
npm install
env -u DATABASE_URL npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Local identity is a **simulated** private-app viewer from `cursor/identity.dev.ts`.

```bash
npm run build
```

### Save something in preview

1. Paste a URL in the top field → **Save**
2. Or load `extension/` unpacked in Chrome; set base URL to `http://localhost:3000`; click the toolbar icon on any page

### Extension

See [`extension/README.md`](extension/README.md).

## Privacy

Always publish as Cursor **private**. Do not switch to public or team visibility.
