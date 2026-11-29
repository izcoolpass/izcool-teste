import { Badge, type BadgeTone } from "@/shared/ui/badge";
import { DEPENDENT_STATUS_LABEL, type DependentStatus } from "../domain/dependent";

const TONE: Record<DependentStatus, BadgeTone> = { approved: "success", pending: "warning", rejected: "danger", removed: "neutral" };

/** Color + icon + text, as every status. */
export function DependentStatusBadge({ status }: { status: DependentStatus }) {
  return <Badge tone={TONE[status]}>{DEPENDENT_STATUS_LABEL[status]}</Badge>;
}
