"use client";

import {
  startTransition,
  useDeferredValue,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  allowlistedPlayerSrc,
  isIconMediaUrl,
  isSocialEmbedProvider,
  readableFallbackTitle,
} from "@/lib/link-kind";
import type { PreviewData } from "@/lib/preview-types";
import type { ContentType, Item } from "@/lib/types";

const SOCIAL_EMBED_SANDBOX =
  "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms";

type Filters = {
  q: string;
  type: ContentType | "";
};

const TYPE_FILTERS: { value: ContentType | ""; label: string }[] = [
  { value: "", label: "All" },
  { value: "link", label: "Links" },
  { value: "image", label: "Images" },
  { value: "note", label: "Notes" },
];

function previewOf(item: Item): PreviewData | null {
  const p = item.preview_data;
  if (p && typeof p === "object" && "kind" in p && p.kind) return p as PreviewData;
  return null;
}

export function LibraryApp({ viewerName }: { viewerName: string | null }) {
  const searchId = useId();
  const pasteId = useId();
  const [items, setItems] = useState<Item[]>([]);
  const [filters, setFilters] = useState<Filters>({ q: "", type: "" });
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
    const params = new URLSearchParams();
    if (next.q.trim()) params.set("q", next.q.trim());
    if (next.type) params.set("type", next.type);
    try {
      const res = await fetch(`/api/items?${params}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`load_failed_${res.status}`);
      const data = (await res.json()) as { items: Item[] };
      setItems(data.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : "load_failed");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load({ ...filters, q: deferredQ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deferredQ, filters.type]);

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

  const empty =
    !loading && items.length === 0 && !filters.q && !filters.type;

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
              onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
              className="min-h-11 w-full rounded-lg border border-line bg-white/50 px-3 font-[family-name:var(--font-display)] text-base text-ink outline-none transition-[border-color] duration-150 ease-[var(--ease-out)] placeholder:text-ink-muted/60 focus:border-accent"
            />
            <div className="flex flex-wrap gap-2" role="group" aria-label="Type filters">
              {TYPE_FILTERS.map((t) => {
                const active = filters.type === t.value;
                return (
                  <button
                    key={t.label}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilters((f) => ({ ...f, type: t.value }))}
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
              Your private library is empty. Paste a URL above — cards show the
              real contents of the link.
            </p>
          </div>
        ) : (
          <div className="columns-1 gap-4 sm:columns-2 lg:columns-3">
            {items.map((item, i) => (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelected(item)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelected(item);
                  }
                }}
                className="motion-rise mb-4 block w-full cursor-pointer break-inside-avoid rounded-xl text-left outline-none transition-transform duration-150 ease-[var(--ease-out)] hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-accent"
                style={{ animationDelay: `${Math.min(i, 12) * 40}ms` }}
              >
                <ItemCard item={item} />
              </div>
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

function cardTitle(item: Item, preview: PreviewData | null): string {
  if (item.title?.trim()) return item.title.trim();
  if (preview?.excerpt?.trim()) return preview.excerpt.trim().slice(0, 160);
  const pageUrl = item.canonical_url || item.url;
  if (pageUrl) return readableFallbackTitle(pageUrl);
  return "Untitled";
}

function heroMediaUrl(
  item: Item,
  preview: PreviewData | null,
): string | null {
  const candidates = [
    preview?.embed?.thumbnail_url,
    preview?.media_url,
    item.image_url,
  ];
  for (const c of candidates) {
    if (c && !isIconMediaUrl(c)) return c;
  }
  return null;
}

function MediaImg({
  src,
  className,
  alt = "",
}: {
  src: string;
  className?: string;
  alt?: string;
}) {
  const [ok, setOk] = useState(true);
  if (!ok || isIconMediaUrl(src)) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      className={className}
      onError={() => setOk(false)}
    />
  );
}

function FaviconImg({ src }: { src: string }) {
  const [ok, setOk] = useState(true);
  if (!ok) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      width={16}
      height={16}
      referrerPolicy="no-referrer"
      loading="lazy"
      className="h-4 w-4 shrink-0 object-contain"
      onError={() => setOk(false)}
    />
  );
}

/** Blocked / no-hero link: small favicon, site, readable title. */
function CompactLinkCard({
  item,
  preview,
  host,
}: {
  item: Item;
  preview: PreviewData | null;
  host: string | null;
}) {
  const favicon = preview?.favicon_url || null;
  const site = preview?.site_name || host || "Link";
  return (
    <article className="rounded-xl bg-white/75 px-3.5 py-3.5">
      <div className="flex items-center gap-2">
        {favicon ? <FaviconImg src={favicon} /> : null}
        <p className="truncate text-xs text-ink-muted">{site}</p>
      </div>
      <h2 className="mt-2 text-sm font-medium leading-snug text-ink line-clamp-3">
        {cardTitle(item, preview)}
      </h2>
    </article>
  );
}

/** Reddit / Instagram allowlisted post embed — load on click or when in view. */
function ClickToEmbed({
  item,
  preview,
  eager = false,
}: {
  item: Item;
  preview: PreviewData;
  /** Drawer: load when scrolled into view without an extra click. */
  eager?: boolean;
}) {
  const embed = preview.embed;
  const src =
    embed && isSocialEmbedProvider(embed.provider)
      ? allowlistedPlayerSrc(embed.provider, embed.id)
      : null;
  const [loaded, setLoaded] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const host = hostOf(item.canonical_url || item.url);
  const tall = embed?.provider === "instagram";

  useEffect(() => {
    if (!eager || loaded || !src || !rootRef.current) return;
    const node = rootRef.current;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setLoaded(true);
          io.disconnect();
        }
      },
      { rootMargin: "80px" },
    );
    io.observe(node);
    return () => io.disconnect();
  }, [eager, loaded, src]);

  if (!src) return null;

  if (loaded) {
    return (
      <div
        className={`w-full overflow-hidden bg-white ${tall ? "min-h-[480px]" : "min-h-[320px]"}`}
        onClick={(e) => e.stopPropagation()}
      >
        <iframe
          title={cardTitle(item, preview)}
          src={src}
          className={`w-full border-0 ${tall ? "h-[540px]" : "h-[420px]"}`}
          sandbox={SOCIAL_EMBED_SANDBOX}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
          allowFullScreen
        />
      </div>
    );
  }

  return (
    <div ref={rootRef} className="px-3.5 pt-3.5">
      <div className="flex items-center gap-2">
        {preview.favicon_url ? (
          <FaviconImg src={preview.favicon_url} />
        ) : null}
        <p className="truncate text-xs text-ink-muted">
          {preview.site_name || host}
        </p>
      </div>
      <h2 className="mt-2 text-sm font-medium leading-snug text-ink line-clamp-3">
        {cardTitle(item, preview)}
      </h2>
      <button
        type="button"
        className="mt-3 w-full rounded-lg border border-line bg-white/80 px-3 py-2 text-sm font-medium text-ink transition-opacity duration-150 ease-[var(--ease-out)] hover:opacity-80"
        onClick={(e) => {
          e.stopPropagation();
          setLoaded(true);
        }}
      >
        Show post
      </button>
    </div>
  );
}

function ClickToPlay({
  item,
  preview,
}: {
  item: Item;
  preview: PreviewData;
}) {
  const [playing, setPlaying] = useState(false);
  const embed = preview.embed;
  const src =
    embed && allowlistedPlayerSrc(embed.provider, embed.id);
  const thumb = heroMediaUrl(item, preview);
  const portrait = embed?.provider === "tiktok";

  if (!src) {
    return thumb ? (
      <MediaImg
        src={thumb}
        className={`${portrait ? "aspect-[9/14]" : "aspect-video"} w-full object-cover`}
      />
    ) : null;
  }

  if (playing) {
    return (
      <div
        className={`bg-ink ${portrait ? "aspect-[9/14]" : "aspect-video"} w-full`}
      >
        <iframe
          title={item.title ?? "Video"}
          src={src}
          className="h-full w-full border-0"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      </div>
    );
  }

  return (
    <div
      className={`relative ${portrait ? "aspect-[9/14]" : "aspect-video"} w-full overflow-hidden bg-ink/90`}
    >
      {thumb ? (
        <MediaImg
          src={thumb}
          className="h-full w-full object-cover opacity-90"
        />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-ink via-ink/95 to-accent/40" />
      )}
      <span className="absolute inset-0 flex items-center justify-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/95 text-ink shadow-md transition-transform duration-150 ease-[var(--ease-out)] group-hover:scale-105">
          <span className="ml-0.5 border-y-[7px] border-l-[12px] border-y-transparent border-l-ink" />
        </span>
      </span>
      <button
        type="button"
        aria-label="Play video"
        className="absolute inset-0"
        onClick={(e) => {
          e.stopPropagation();
          setPlaying(true);
        }}
      />
    </div>
  );
}

function ItemCard({ item }: { item: Item }) {
  const preview = previewOf(item);
  const host = hostOf(item.canonical_url || item.url);
  const hero = heroMediaUrl(item, preview);

  if (item.content_type === "note") {
    return (
      <article className="rounded-xl bg-[#f4efe3] px-4 py-5 text-ink">
        <p className="whitespace-pre-wrap font-[family-name:var(--font-display)] text-lg leading-snug">
          {item.note ?? item.title}
        </p>
      </article>
    );
  }

  if (preview?.kind === "video" && preview.embed) {
    return (
      <article className="group overflow-hidden rounded-xl bg-white/70">
        <ClickToPlay item={item} preview={preview} />
        <div className="space-y-1 px-3 py-3">
          <h2 className="line-clamp-2 text-sm font-medium text-ink">
            {cardTitle(item, preview)}
          </h2>
          {preview.author ? (
            <p className="text-xs text-ink-muted">{preview.author}</p>
          ) : null}
        </div>
      </article>
    );
  }

  if (
    preview?.embed &&
    isSocialEmbedProvider(preview.embed.provider) &&
    allowlistedPlayerSrc(preview.embed.provider, preview.embed.id)
  ) {
    return (
      <article className="overflow-hidden rounded-xl bg-white/80 pb-3.5">
        <ClickToEmbed item={item} preview={preview} />
      </article>
    );
  }

  if (preview?.kind === "social") {
    return (
      <article className="overflow-hidden rounded-xl bg-white/80">
        {hero ? (
          <MediaImg
            src={hero}
            className="aspect-[16/10] w-full object-cover"
          />
        ) : null}
        <div className="space-y-2 px-3 py-3">
          {preview.author ? (
            <p className="text-xs font-medium text-accent">{preview.author}</p>
          ) : null}
          <p className="whitespace-pre-wrap text-sm leading-snug text-ink">
            {(preview.excerpt || preview.text || item.description || "").slice(
              0,
              320,
            )}
          </p>
          <p className="text-xs text-ink-muted">
            {preview.site_name || host}
          </p>
        </div>
      </article>
    );
  }

  if (preview?.kind === "article") {
    // No real image → text-only (never stretch a favicon)
    if (!hero) {
      return (
        <article className="rounded-xl bg-white/70 px-3.5 py-3.5">
          <h2 className="text-sm font-medium leading-snug text-ink line-clamp-3">
            {cardTitle(item, preview)}
          </h2>
          {preview.excerpt ? (
            <p className="mt-2 line-clamp-5 text-xs leading-relaxed text-ink-muted">
              {preview.excerpt}
            </p>
          ) : null}
          {host ? (
            <p className="mt-2 text-xs text-ink-muted/80">{host}</p>
          ) : null}
        </article>
      );
    }
    return (
      <article className="overflow-hidden rounded-xl bg-white/70">
        <MediaImg src={hero} className="aspect-[16/10] w-full object-cover" />
        <div className="space-y-2 px-3 py-3">
          <h2 className="line-clamp-2 text-sm font-medium text-ink">
            {cardTitle(item, preview)}
          </h2>
          {preview.excerpt ? (
            <p className="line-clamp-4 text-xs leading-relaxed text-ink-muted">
              {preview.excerpt}
            </p>
          ) : null}
          {host ? <p className="text-xs text-ink-muted/80">{host}</p> : null}
        </div>
      </article>
    );
  }

  if (
    preview?.kind === "media" ||
    (item.content_type === "image" && item.image_url)
  ) {
    const media = preview?.media_url || item.image_url!;
    const mediaType = preview?.media_type || "image";
    return (
      <article className="overflow-hidden rounded-xl bg-white/50">
        {mediaType === "video" ? (
          <video
            src={media}
            controls
            preload="metadata"
            className="w-full"
            onClick={(e) => e.stopPropagation()}
          />
        ) : mediaType === "audio" ? (
          <div className="px-3 py-4">
            <audio
              src={media}
              controls
              preload="metadata"
              className="w-full"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        ) : (
          <MediaImg
            src={media}
            className="h-auto w-full object-cover"
            alt={item.title ?? ""}
          />
        )}
        {item.title && item.title !== "Image" ? (
          <p className="px-3 py-2 text-sm text-ink-muted">{item.title}</p>
        ) : null}
      </article>
    );
  }

  // OG / blocked / legacy: real image OR compact favicon card
  if (hero) {
    return (
      <article className="overflow-hidden rounded-xl bg-white/70">
        <MediaImg src={hero} className="aspect-[16/10] w-full object-cover" />
        <div className="space-y-1 px-3 py-3">
          <h2 className="line-clamp-2 text-sm font-medium leading-snug text-ink">
            {cardTitle(item, preview)}
          </h2>
          {item.description ? (
            <p className="line-clamp-2 text-xs text-ink-muted">
              {item.description}
            </p>
          ) : null}
        </div>
      </article>
    );
  }

  return <CompactLinkCard item={item} preview={preview} host={host} />;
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
  const preview = previewOf(item);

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
            {preview?.kind || item.content_type}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-2 py-1 text-sm text-ink-muted hover:bg-white/70"
          >
            Close
          </button>
        </div>

        {preview?.kind === "video" && preview.embed ? (
          <ClickToPlay item={item} preview={preview} />
        ) : preview?.embed &&
          isSocialEmbedProvider(preview.embed.provider) &&
          allowlistedPlayerSrc(preview.embed.provider, preview.embed.id) ? (
          <div className="border-b border-line pb-2">
            <ClickToEmbed item={item} preview={preview} eager />
          </div>
        ) : preview?.kind === "media" && preview.media_url ? (
          preview.media_type === "video" ? (
            <video src={preview.media_url} controls className="w-full" />
          ) : preview.media_type === "audio" ? (
            <div className="px-4 pt-4">
              <audio src={preview.media_url} controls className="w-full" />
            </div>
          ) : (
            <MediaImg
              src={preview.media_url}
              className="max-h-80 w-full object-contain bg-white/40"
            />
          )
        ) : heroMediaUrl(item, preview) ? (
          <MediaImg
            src={heroMediaUrl(item, preview)!}
            className="max-h-72 w-full object-cover"
          />
        ) : null}

        <div className="flex flex-1 flex-col gap-4 px-4 py-5">
          <h2 className="font-[family-name:var(--font-display)] text-2xl font-medium tracking-tight text-ink">
            {cardTitle(item, preview)}
          </h2>
          {preview?.author ? (
            <p className="text-sm text-accent">{preview.author}</p>
          ) : null}

          {item.content_type === "note" && item.note ? (
            <blockquote className="rounded-lg bg-[#f4efe3] px-3 py-3 text-sm leading-relaxed text-ink">
              {item.note}
            </blockquote>
          ) : null}

          {(preview?.text || item.description) && item.content_type !== "note" ? (
            <div className="whitespace-pre-wrap text-sm leading-relaxed text-ink-muted">
              {preview?.kind === "article"
                ? preview.text
                : preview?.text || item.description}
            </div>
          ) : null}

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
            {item.content_type !== "note" ? (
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
