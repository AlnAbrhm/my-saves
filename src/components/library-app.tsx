"use client";

import {
  startTransition,
  useDeferredValue,
  useEffect,
  useId,
  useState,
} from "react";
import type { Category, ContentType, Item } from "@/lib/types";

type Filters = {
  q: string;
  type: ContentType | "";
  category: string;
};

const TYPE_FILTERS: { value: ContentType | ""; label: string }[] = [
  { value: "", label: "All" },
  { value: "link", label: "Links" },
  { value: "image", label: "Images" },
  { value: "note", label: "Notes" },
];

export function LibraryApp({ viewerName }: { viewerName: string | null }) {
  const searchId = useId();
  const pasteId = useId();
  const [items, setItems] = useState<Item[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [filters, setFilters] = useState<Filters>({
    q: "",
    type: "",
    category: "",
  });
  const deferredQ = useDeferredValue(filters.q);
  const [loading, setLoading] = useState(true);
  const [pasteUrl, setPasteUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [selected, setSelected] = useState<Item | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load(next: Filters = filters) {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ include: "meta" });
    if (next.q.trim()) params.set("q", next.q.trim());
    if (next.type) params.set("type", next.type);
    if (next.category) params.set("category", next.category);
    try {
      const res = await fetch(`/api/items?${params}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`load_failed_${res.status}`);
      const data = (await res.json()) as {
        items: Item[];
        categories?: Category[];
      };
      setItems(data.items);
      if (data.categories) setCategories(data.categories);
    } catch (e) {
      setError(e instanceof Error ? e.message : "load_failed");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load({ ...filters, q: deferredQ });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload on deferred search / type / category
  }, [deferredQ, filters.type, filters.category]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(t);
  }, [toast]);

  async function onPasteSave(e: React.FormEvent) {
    e.preventDefault();
    const url = pasteUrl.trim();
    if (!url || saving) return;
    setSaving(true);
    try {
      const res = await fetch("/api/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url, content_type: "link", source: "web" }),
      });
      const data = (await res.json()) as {
        item?: Item;
        duplicate?: boolean;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "save_failed");
      setPasteUrl("");
      setToast(data.duplicate ? "Already saved" : "Saved");
      startTransition(() => {
        void load();
      });
      if (data.item) setSelected(data.item);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function onDelete(id: string) {
    const res = await fetch(`/api/items/${id}`, { method: "DELETE" });
    if (!res.ok && res.status !== 204) {
      setToast("Delete failed");
      return;
    }
    setSelected(null);
    setToast("Deleted");
    void load();
  }

  const empty = !loading && items.length === 0 && !filters.q && !filters.type && !filters.category;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b border-line bg-paper/85 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-baseline gap-3">
              <p className="font-[family-name:var(--font-display)] text-xl font-medium tracking-tight text-ink sm:text-2xl">
                my-saves
              </p>
              <nav aria-label="Primary" className="text-sm text-ink-muted">
                Library
              </nav>
            </div>
            {viewerName ? (
              <p className="truncate text-sm text-ink-muted">{viewerName}</p>
            ) : null}
          </div>

          <form
            onSubmit={onPasteSave}
            className="flex flex-col gap-2 sm:flex-row sm:items-center"
          >
            <label htmlFor={pasteId} className="sr-only">
              Paste a URL to save
            </label>
            <input
              id={pasteId}
              type="url"
              inputMode="url"
              placeholder="Paste a URL to save…"
              value={pasteUrl}
              onChange={(e) => setPasteUrl(e.target.value)}
              className="min-h-11 w-full flex-1 rounded-lg border border-line bg-white/70 px-3 text-base text-ink outline-none transition-[border-color,box-shadow] duration-150 ease-[var(--ease-out)] placeholder:text-ink-muted/70 focus:border-accent focus:shadow-[0_0_0_3px_var(--accent-soft)]"
            />
            <button
              type="submit"
              disabled={saving || !pasteUrl.trim()}
              className="min-h-11 shrink-0 rounded-lg bg-accent px-4 text-sm font-medium text-white transition-opacity duration-150 ease-[var(--ease-out)] enabled:hover:opacity-90 disabled:opacity-40"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </form>

          <div className="flex flex-col gap-2">
            <label htmlFor={searchId} className="sr-only">
              Search library
            </label>
            <input
              id={searchId}
              type="search"
              placeholder="Search my saves…"
              value={filters.q}
              onChange={(e) =>
                setFilters((f) => ({ ...f, q: e.target.value }))
              }
              className="min-h-11 w-full rounded-lg border border-line bg-white/50 px-3 font-[family-name:var(--font-display)] text-base text-ink outline-none transition-[border-color] duration-150 ease-[var(--ease-out)] placeholder:text-ink-muted/60 focus:border-accent"
            />
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-label="Filters"
            >
              {TYPE_FILTERS.map((t) => {
                const active = filters.type === t.value;
                return (
                  <button
                    key={t.label}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setFilters((f) => ({ ...f, type: t.value }))
                    }
                    className={`rounded-md px-2.5 py-1 text-sm transition-colors duration-150 ease-[var(--ease-out)] ${
                      active
                        ? "bg-ink text-paper"
                        : "bg-white/60 text-ink-muted hover:bg-white"
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
              {categories.map((c) => {
                const active = filters.category === c.slug;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setFilters((f) => ({
                        ...f,
                        category: active ? "" : c.slug,
                      }))
                    }
                    className={`rounded-md px-2.5 py-1 text-sm transition-colors duration-150 ease-[var(--ease-out)] ${
                      active
                        ? "bg-accent text-white"
                        : "bg-accent-soft/60 text-ink-muted hover:bg-accent-soft"
                    }`}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {error ? (
          <p className="text-sm text-red-700" role="alert">
            Couldn’t load library ({error}).
          </p>
        ) : null}

        {empty ? (
          <div className="flex min-h-[50vh] flex-col items-center justify-center text-center">
            <p className="motion-brand font-[family-name:var(--font-display)] text-4xl font-medium tracking-tight text-ink sm:text-5xl">
              my-saves
            </p>
            <p className="motion-rise motion-rise-delay mt-4 max-w-md text-base text-ink-muted">
              Your private library is empty. Paste a URL above — or use the
              browser extension — and it lands here without filing.
            </p>
          </div>
        ) : (
          <div className="columns-1 gap-4 sm:columns-2 lg:columns-3">
            {items.map((item, i) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelected(item)}
                className="motion-rise mb-4 block w-full break-inside-avoid rounded-xl text-left outline-none transition-transform duration-150 ease-[var(--ease-out)] hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-accent"
                style={{ animationDelay: `${Math.min(i, 12) * 40}ms` }}
              >
                <ItemCard item={item} />
              </button>
            ))}
          </div>
        )}

        {loading && items.length === 0 && !empty ? (
          <p className="text-sm text-ink-muted">Loading…</p>
        ) : null}
      </main>

      {toast ? (
        <div
          role="status"
          className="motion-rise fixed bottom-5 left-1/2 z-40 -translate-x-1/2 rounded-lg bg-ink px-4 py-2 text-sm text-paper shadow-lg"
        >
          {toast}
        </div>
      ) : null}

      {selected ? (
        <DetailDrawer
          item={selected}
          onClose={() => setSelected(null)}
          onDelete={() => void onDelete(selected.id)}
          onRefreshed={(item) => {
            setSelected(item);
            void load();
          }}
        />
      ) : null}
    </div>
  );
}

function hostOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function previewCandidates(item: Item): string[] {
  const og = item.raw_meta?.og as { favicon_url?: string } | undefined;
  const out: string[] = [];
  if (item.image_url) out.push(item.image_url);
  if (og?.favicon_url && !out.includes(og.favicon_url)) out.push(og.favicon_url);
  const page = item.canonical_url || item.url;
  if (page) {
    try {
      const fav = `${new URL(page).origin}/favicon.ico`;
      if (!out.includes(fav)) out.push(fav);
    } catch {
      /* ignore */
    }
  }
  return out;
}

function CardPreview({ item }: { item: Item }) {
  const [idx, setIdx] = useState(0);
  const candidates = previewCandidates(item);
  const src = candidates[idx] ?? null;
  const host = hostOf(item.canonical_url || item.url);

  if (!src) {
    return (
      <div className="flex aspect-[16/10] flex-col items-center justify-center gap-1 bg-accent-soft/50 px-3 text-center">
        <span className="text-xs font-medium uppercase tracking-wide text-ink-muted/80">
          Link
        </span>
        {host ? (
          <span className="truncate text-sm text-ink-muted">{host}</span>
        ) : null}
      </div>
    );
  }

  const isIconFallback = idx > 0;

  return (
    <div
      className={`relative overflow-hidden bg-accent-soft/30 ${
        isIconFallback ? "aspect-[16/10]" : "aspect-[16/10]"
      }`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        key={src}
        src={src}
        alt=""
        referrerPolicy="no-referrer"
        loading="lazy"
        className={
          isIconFallback
            ? "absolute left-1/2 top-1/2 h-12 w-12 -translate-x-1/2 -translate-y-1/2 object-contain"
            : "h-full w-full object-cover transition-opacity duration-200 ease-[var(--ease-out)]"
        }
        onError={() => setIdx((i) => i + 1)}
      />
      {isIconFallback && host ? (
        <span className="absolute inset-x-0 bottom-2 truncate px-2 text-center text-xs text-ink-muted">
          {host}
        </span>
      ) : null}
    </div>
  );
}

function ItemCard({ item }: { item: Item }) {
  if (item.content_type === "image" && item.image_url) {
    return (
      <figure className="overflow-hidden rounded-xl bg-white/50">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={item.image_url}
          alt={item.title ?? "Saved image"}
          referrerPolicy="no-referrer"
          className="h-auto w-full object-cover"
          loading="lazy"
        />
        {item.title ? (
          <figcaption className="px-2 py-2 text-sm text-ink-muted">
            {item.title}
          </figcaption>
        ) : null}
      </figure>
    );
  }

  if (item.content_type === "note") {
    return (
      <article className="rounded-xl bg-[#f4efe3] px-4 py-5 text-ink">
        <p className="whitespace-pre-wrap font-[family-name:var(--font-display)] text-lg leading-snug">
          {item.note ?? item.title}
        </p>
      </article>
    );
  }

  return (
    <article className="overflow-hidden rounded-xl bg-white/70">
      <CardPreview item={item} />
      <div className="space-y-1 px-3 py-3">
        <h2 className="line-clamp-2 text-sm font-medium text-ink">
          {item.title ?? item.url ?? "Untitled"}
        </h2>
        {item.description ? (
          <p className="line-clamp-2 text-xs text-ink-muted">
            {item.description}
          </p>
        ) : null}
        {hostOf(item.canonical_url || item.url) ? (
          <p className="truncate text-xs text-ink-muted/80">
            {hostOf(item.canonical_url || item.url)}
          </p>
        ) : null}
      </div>
    </article>
  );
}

function DetailDrawer({
  item,
  onClose,
  onDelete,
  onRefreshed,
}: {
  item: Item;
  onClose: () => void;
  onDelete: () => void;
  onRefreshed: (item: Item) => void;
}) {
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function onRefreshPreview() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const res = await fetch(
        `/api/items/${item.id}?action=refresh-preview`,
        { method: "POST" },
      );
      if (!res.ok) return;
      const data = (await res.json()) as { item: Item };
      onRefreshed(data.item);
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="presentation">
      <button
        type="button"
        aria-label="Close detail"
        className="absolute inset-0 bg-ink/25 backdrop-blur-[2px] transition-opacity duration-200 ease-[var(--ease-out)]"
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={item.title ?? "Saved item"}
        className="drawer-panel relative z-10 flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-line bg-paper shadow-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <p className="text-sm font-medium capitalize text-ink-muted">
            {item.content_type}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-2 py-1 text-sm text-ink-muted hover:bg-white/70"
          >
            Close
          </button>
        </div>

        {item.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.image_url}
            alt=""
            referrerPolicy="no-referrer"
            className="max-h-72 w-full object-cover"
          />
        ) : item.content_type === "link" ? (
          <div className="px-4 pt-4">
            <CardPreview item={item} />
          </div>
        ) : null}

        <div className="flex flex-1 flex-col gap-4 px-4 py-5">
          <h2 className="font-[family-name:var(--font-display)] text-2xl font-medium tracking-tight text-ink">
            {item.title ?? "Untitled"}
          </h2>
          {item.description ? (
            <p className="text-sm leading-relaxed text-ink-muted">
              {item.description}
            </p>
          ) : null}
          {item.note ? (
            <blockquote className="rounded-lg bg-[#f4efe3] px-3 py-3 text-sm leading-relaxed text-ink">
              {item.note}
            </blockquote>
          ) : null}

          <div className="flex flex-wrap gap-2">
            {item.categories.map((c) => (
              <span
                key={c.id}
                className="rounded-md bg-accent-soft px-2 py-0.5 text-xs text-ink"
              >
                {c.name}
              </span>
            ))}
            {item.tags.map((t) => (
              <span
                key={t.id}
                className="rounded-md bg-white/80 px-2 py-0.5 text-xs text-ink-muted"
              >
                #{t.name}
              </span>
            ))}
          </div>

          {item.url ? (
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm font-medium text-accent underline-offset-2 hover:underline"
            >
              Open original
            </a>
          ) : null}

          <div className="mt-auto flex flex-wrap gap-2 border-t border-line pt-4">
            {item.content_type === "link" || item.content_type === "image" ? (
              <button
                type="button"
                onClick={() => void onRefreshPreview()}
                disabled={refreshing}
                className="rounded-lg border border-line bg-white/70 px-3 py-2 text-sm text-ink transition-opacity hover:opacity-80 disabled:opacity-40"
              >
                {refreshing ? "Refreshing…" : "Refresh preview"}
              </button>
            ) : null}
            <button
              type="button"
              onClick={onDelete}
              className="rounded-lg px-3 py-2 text-sm text-red-700 hover:bg-red-50"
            >
              Delete
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
