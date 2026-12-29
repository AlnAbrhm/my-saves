# my-saves

Allan Abraham’s **private** personal second brain — save without filing, browse by recognition.

This is a Cursor-hosted **private** app (never public or team). Only you can open it. There is no multi-user, sharing, invites, or collaboration.

## Stack

- Next.js App Router + TypeScript
- Postgres via `cursor-app.json` (`DATABASE_URL` on publish; PGlite locally)
- Cursor identity for the signed-in viewer (no custom login)

## Phase 0 (this branch)

Skeleton only:

- Empty Library shell (brand + empty state)
- Health API at `/api/health`
- Database helper + migrate script (schema arrives in Phase 1)
- App identity helper under `cursor/`

## Local development

```bash
npm install
env -u DATABASE_URL npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Local identity is a **simulated** private-app viewer from `cursor/identity.dev.ts` — not a real signed-in session.

```bash
npm run build
```

## Privacy

Always publish as Cursor **private**. Do not switch to public or team visibility.
