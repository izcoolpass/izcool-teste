import { Badge, type BadgeTone } from "@/shared/ui/badge";
import { NETWORK_STATUS_LABEL } from "../domain/network";

const TONE: Record<keyof typeof NETWORK_STATUS_LABEL, BadgeTone> = { active: "success", suspended: "warning", cancelled: "danger" };

/** Colour, icon (from the tone) and text: never colour alone. */
export function NetworkStatusBadge({ status }: { status: keyof typeof NETWORK_STATUS_LABEL }) {
  return <Badge tone={TONE[status]}>{NETWORK_STATUS_LABEL[status]}</Badge>;
}
