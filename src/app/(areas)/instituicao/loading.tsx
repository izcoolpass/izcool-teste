import { Skeleton } from "@/shared/ui/feedback";

/** Shared by every school page: the page header (title and description) and the first block under it. */
export default function Loading() {
  return (
    <div aria-busy className="flex flex-col gap-6">
      <span className="sr-only">Carregando…</span>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <Skeleton className="h-64 w-full rounded-card" />
    </div>
  );
}
