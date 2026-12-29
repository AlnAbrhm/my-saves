-- Additive: stored link contents / structured preview (never PreviewData in src/lib/preview-types.ts)
alter table items add column preview_data jsonb not null default '{}'::jsonb;
