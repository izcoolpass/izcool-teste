import { IdCard } from "lucide-react";
import type { ClientTerms } from "@/shared/domain/client-terms";
import { Alert } from "@/shared/ui/alert";
import { StatusBadge } from "@/shared/ui/badge";
import type { FormState } from "@/shared/ui/form-status";
import type { StatusChoice } from "@/shared/ui/status-choice";
import { StatusReasonDialog } from "@/shared/ui/status-reason-dialog";
import { MEMBER_TRANSITIONS, type MemberStatus, type RegistrableKind } from "../domain/member";

export const MEMBER_STATUS_LABEL: Record<MemberStatus, string> = {
  active: "Ativo",
  suspended: "Suspenso",
  cancelled: "Matrícula cancelada",
  graduated: "Formado",
  dismissed: "Desligado",
};

/** Closing a card cannot be undone (MEMBER_TRANSITIONS has no way out of these three). */
export const MEMBER_STATUS_CHOICES: Readonly<Record<string, StatusChoice>> = {
  cancelled: { confirmLabel: "Encerrar vínculo", irreversible: true },
  graduated: { confirmLabel: "Encerrar vínculo", irreversible: true },
  dismissed: { confirmLabel: "Encerrar vínculo", irreversible: true },
};

export function MemberStatusBadge({ status }: { status: MemberStatus }) {
  return <StatusBadge status={status} label={MEMBER_STATUS_LABEL[status]} />;
}

/** Suspend, reactivate or close one card; only the transitions the domain allows for its kind. */
export function MemberStatusDialog({ memberId, memberName, kind, status, action, only, triggerLabel = "Alterar situação", terms: t }: {
  memberId: string;
  memberName: string;
  kind: RegistrableKind;
  status: MemberStatus;
  action: (state: FormState, data: FormData) => Promise<FormState>;
  /** Narrows the offered transitions (e.g. just "active" for a "Reativar" shortcut on a list row). */
  only?: readonly MemberStatus[];
  triggerLabel?: string;
  terms: ClientTerms;
}) {
  const targets = MEMBER_TRANSITIONS[kind][status].filter((s) => !only || only.includes(s));
  return (
    <StatusReasonDialog
      triggerLabel={triggerLabel}
      title="Alterar situação da carteirinha"
      description={memberName}
      icon={<IdCard />}
      statuses={targets.map((s) => ({ value: s, label: MEMBER_STATUS_LABEL[s] }))}
      fields={{ memberId }}
      action={action}
      successMessage="Situação da carteirinha atualizada."
      choices={MEMBER_STATUS_CHOICES}
      irreversibleWarning={
        <Alert tone="warning" title="Encerrar um vínculo não tem volta">
          {kind === "student"
            ? `Matrícula cancelada e formado não podem ser reativados. Os dependentes do ${t.student} acompanham a mudança.`
            : `Um ${t.employee} desligado não pode ser reativado.`}
        </Alert>
      }
    />
  );
}
