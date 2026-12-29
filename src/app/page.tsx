import { Suspense } from "react";
import { headers } from "next/headers";
import { getIdentity } from "../../cursor/identity";

async function ViewerLabel() {
  const identity = await getIdentity(await headers());
  const viewerName =
    identity.verified && identity.kind === "person" && identity.name
      ? identity.name
      : null;
  const simulated =
    identity.verified && "simulated" in identity && identity.simulated === true;

  if (!viewerName) return null;

  return (
    <p className="truncate text-sm text-ink-muted" title={viewerName}>
      {viewerName}
      {simulated ? " · local preview" : null}
    </p>
  );
}

export default function LibraryPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-10 border-b border-line bg-paper/80 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <nav aria-label="Primary">
            <span className="text-sm font-medium tracking-wide text-ink">
              Library
            </span>
          </nav>
          <Suspense fallback={null}>
            <ViewerLabel />
          </Suspense>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-10 sm:px-6 sm:py-16">
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          <p className="motion-brand font-[family-name:var(--font-display)] text-5xl font-medium tracking-tight text-ink sm:text-6xl">
            my-saves
          </p>
          <p className="motion-rise motion-rise-delay mt-4 max-w-md text-base text-ink-muted sm:text-lg">
            Your private library is empty. Saves will land here — links, images,
            and notes — without filing.
          </p>
          <p className="motion-rise motion-rise-delay-2 mt-8 text-sm text-ink-muted/80">
            Capture comes next. For now, this is the shell.
          </p>
        </div>
      </main>
    </div>
  );
}
