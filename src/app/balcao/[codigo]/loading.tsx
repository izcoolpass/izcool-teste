import { Skeleton } from "@/shared/ui/feedback";

export default function Loading() {
  return (
    <div aria-busy className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-10">
      <span className="sr-only">Carregando…</span>
      <Skeleton className="mx-auto size-14 rounded-full" />
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-12 w-full" />
    </div>
  );
}
