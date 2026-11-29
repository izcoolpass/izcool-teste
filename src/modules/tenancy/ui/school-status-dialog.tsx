import { Building2 } from "lucide-react";
import { Badge, type BadgeTone } from "@/shared/ui/badge";
import type { FormState } from "@/shared/ui/form-status";
import { Alert } from "@/shared/ui/alert";
import type { StatusChoice } from "@/shared/ui/status-choice";
import { StatusReasonDialog } from "@/shared/ui/status-reason-dialog";
import { SCHOOL_STATUS_LABEL, SCHOOL_TRANSITIONS, type SchoolStatus } from "../domain/school";


/** Cancelled is terminal (SCHOOL_TRANSITIONS[cancelled] is empty); suspending blocks the school but can be reverted. */
export const SCHOOL_STATUS_CHOICES: Readonly<Record<string, StatusChoice>> = {
  suspended: { confirmLabel: "Suspender instituição", destructive: true },
  cancelled: { confirmLabel: "Cancelar instituição", irreversible: true },
};

const TONE: Record<SchoolStatus, BadgeTone> = { trial: "info", active: "success", suspended: "warning", cancelled: "danger" };

export function SchoolStatusBadge({ status }: { status: SchoolStatus }) {
  return <Badge tone={TONE[status]}>{SCHOOL_STATUS_LABEL[status]}</Badge>;
}

/** Commercial status change of one school; only the transitions the domain allows are offered. */
export function SchoolStatusDialog({ schoolId, schoolName, status, action }: {
  schoolId: string;
  schoolName: string;
  status: SchoolStatus;
  action: (state: FormState, data: FormData) => Promise<FormState>;
}) {
  return (
    <StatusReasonDialog
      triggerLabel="Alterar situação"
      title="Alterar situação da instituição"
      description={schoolName}
      icon={<Building2 />}
      statuses={SCHOOL_TRANSITIONS[status].map((s) => ({ value: s, label: SCHOOL_STATUS_LABEL[s] }))}
      fields={{ schoolId }}
      action={action}
      successMessage="Situação da instituição atualizada."
      choices={SCHOOL_STATUS_CHOICES}
      irreversibleWarning={
        <Alert tone="warning" title="Cancelar a instituição não tem volta">
          Uma instituição cancelada não pode ser reativada. Todos os membros deixam de usar as carteirinhas.
        </Alert>
      }
    />
  );
}
