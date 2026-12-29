import { Suspense } from "react";
import { connection } from "next/server";
import { headers } from "next/headers";
import { LibraryApp } from "@/components/library-app";
import { getIdentity } from "../../cursor/identity";

async function LibraryShell() {
  // Request-time identity (devViewer uses Date.now) — stay off the prerender path.
  await connection();
  const identity = await getIdentity(await headers());
  const viewerName =
    identity.verified && identity.kind === "person" && identity.name
      ? identity.name +
        (identity.simulated ? " · local preview" : "")
      : null;

  return <LibraryApp viewerName={viewerName} />;
}

export default function LibraryPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center text-ink-muted">
          Loading my-saves…
        </div>
      }
    >
      <LibraryShell />
    </Suspense>
  );
}
