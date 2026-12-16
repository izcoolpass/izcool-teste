import { Skeleton } from "@/shared/ui/feedback";

export default function Loading() {
  return (
    <div aria-busy className="flex flex-col gap-4">
      <span className="sr-only">Carregando…</span>
      <Skeleton className="h-9 w-56" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}
