import { StatusBadge } from "@/shared/ui/badge";
import type { ReviewStatus } from "../domain/change-request";

export const CHANGE_REQUEST_STATUS_LABEL: Record<ReviewStatus, string> = {
  pending: "Aguardando resposta",
  approved: "Corrigido",
  rejected: "Recusado",
};

export function ChangeRequestStatusBadge({ status }: { status: ReviewStatus }) {
  return <StatusBadge status={status} label={CHANGE_REQUEST_STATUS_LABEL[status]} />;
}
