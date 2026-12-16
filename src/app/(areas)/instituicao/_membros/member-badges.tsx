import type { PhotoState } from "@/modules/membership";
import { Badge, type BadgeTone } from "@/shared/ui/badge";

const PHOTO: Record<PhotoState, { label: string; tone: BadgeTone }> = {
  missing: { label: "Sem foto", tone: "neutral" },
  pending: { label: "Foto em análise", tone: "warning" },
  approved: { label: "Foto aprovada", tone: "success" },
  rejected: { label: "Foto reprovada", tone: "danger" },
};

/** No approved photo means no discount (D08), so the photo state is always visible. */
export function PhotoBadge({ state }: { state: PhotoState }) {
  return <Badge tone={PHOTO[state].tone}>{PHOTO[state].label}</Badge>;
}

export function AccessBadge({ activated }: { activated: boolean }) {
  return <Badge tone={activated ? "success" : "neutral"}>{activated ? "Acesso ativo" : "Sem acesso"}</Badge>;
}
