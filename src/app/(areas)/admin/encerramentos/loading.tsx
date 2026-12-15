import { Skeleton } from "@/shared/ui/feedback";

export default function Loading() {
  return (
    <div aria-busy className="flex flex-col gap-4">
      <span className="sr-only">Carregando…</span>
      <Skeleton className="h-9 w-40" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-48 w-full" />
    </div>
  );
}
