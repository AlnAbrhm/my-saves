-- Phase 1 library schema (single owner — no users table)

create table if not exists categories (
  id text primary key,
  name text not null,
  slug text not null unique,
  color text,
  created_at timestamptz not null default now()
);

create table if not exists tags (
  id text primary key,
  name text not null,
  slug text not null unique
);

create table if not exists items (
  id text primary key,
  url text,
  canonical_url text unique,
  title text,
  note text,
  description text,
  image_url text,
  content_type text not null default 'link'
    check (content_type in ('link', 'image', 'note', 'pdf', 'other')),
  source text not null default 'web'
    check (source in ('extension', 'web', 'other')),
  status text not null default 'pending'
    check (status in ('pending', 'ready', 'failed')),
  raw_meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists items_created_at_idx on items (created_at desc);
create index if not exists items_content_type_idx on items (content_type);
create index if not exists items_status_idx on items (status);

create table if not exists item_categories (
  item_id text not null references items (id) on delete cascade,
  category_id text not null references categories (id) on delete cascade,
  primary key (item_id, category_id)
);

create table if not exists item_tags (
  item_id text not null references items (id) on delete cascade,
  tag_id text not null references tags (id) on delete cascade,
  primary key (item_id, tag_id)
);

-- Fixed starter taxonomy
insert into categories (id, name, slug, color) values
  ('cat_design', 'Design', 'design', '#5b8a72'),
  ('cat_code', 'Code', 'code', '#4a6fa5'),
  ('cat_reading', 'Reading', 'reading', '#8a6b4a'),
  ('cat_shopping', 'Shopping', 'shopping', '#a55b6b'),
  ('cat_media', 'Media', 'media', '#6b5ba5'),
  ('cat_reference', 'Reference', 'reference', '#5b7a8a'),
  ('cat_personal', 'Personal', 'personal', '#7a8a5b'),
  ('cat_uncategorized', 'Uncategorized', 'uncategorized', '#8a8a8a')
on conflict (slug) do nothing;
