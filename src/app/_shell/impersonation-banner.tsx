import { Eye } from "lucide-react";
import { requireActor, untilLabel } from "@/modules/identity";
import type { Area } from "@/shared/domain/access";

/**
 * D157: the permanent bar of support mode. Red, sticky, never dismissable; "Encerrar" is a plain POST form (no JS needed,
 * and a Server Action would be refused in this mode). The gate is the page's own `requireActor` (cached per request).
 */
export async function ImpersonationBanner({ area }: { area: Area }) {
  const { impersonation } = await requireActor(area);
  if (!impersonation) return null;
  return (
    <div role="status" className="sticky top-0 z-(--z-sticky) flex min-h-11 items-center justify-between gap-3 sm:justify-center bg-denied-fill px-4 py-1 text-body-md font-semibold text-white">
      <p className="flex items-center gap-2">
        <Eye aria-hidden className="size-4 shrink-0" />
        <span>
          Modo suporte · <span className="max-sm:sr-only">Você está vendo como </span>
          {impersonation.targetName} · {untilLabel(impersonation.expiresAt)}
        </span>
      </p>
      <form method="post" action="/admin/suporte/encerrar">
        <button type="submit" className="min-h-11 shrink-0 rounded-control border border-white px-4 text-body-md font-semibold text-white hover:brightness-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
          Encerrar
        </button>
      </form>
    </div>
  );
}
