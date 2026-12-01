import type { Route } from "next";
import type { FormState } from "@/shared/ui/form-status";
import { Badge } from "@/shared/ui/badge";
import { ButtonLink } from "@/shared/ui/button-link";
import type { MfaStatus } from "../application/status";
import { RegenerateCodes } from "./regenerate-codes";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

const DAY = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" });
const TIME = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const when = (date: Date) => `${DAY.format(date)} às ${TIME.format(date)}`;

interface PanelProps {
  status: MfaStatus;
  regenerate: Action;
  /** D154: the other areas' pages; the defaults are the super admin's (D120). */
  enrollHref?: string;
  doneHref?: string;
  /** D154: off is a choice there (neutral, with a guide first); for the super admin it is a pending duty. */
  optional?: boolean;
}

/**
 * "Verificação em duas etapas" on an account page. There is no switch to turn it off:
 * removing it is a maintenance script, on purpose (D120, D154).
 */
export function MfaAccountPanel({ status, regenerate, enrollHref = "/admin/verificacao/ativar", doneHref = "/admin/conta", optional = false }: PanelProps) {
  if (!status.enabled || !status.enabledSince) {
    return (
      <div className="flex flex-col gap-3">
        <Badge tone={optional ? "neutral" : "warning"} className="self-start">{optional ? "Desligada" : "Não ativa"}</Badge>
        {optional ? <p className="text-body-md text-muted-foreground">Antes de ativar, mostramos como funciona e qual app instalar no celular. Leva uns 2 minutos.</p> : null}
        <ButtonLink href={enrollHref as Route} className="self-start">
          {optional ? "Ver como funciona e ativar" : "Ativar agora"}
        </ButtonLink>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="success">Ativa desde {when(status.enabledSince)}</Badge>
        {status.codesGeneratedAt ? <Badge tone="info">Códigos gerados em {when(status.codesGeneratedAt)}</Badge> : null}
        <span className="text-body-md text-muted-foreground">
          {status.unusedCodes === 1 ? "1 código de recuperação sobrando" : `${status.unusedCodes} códigos de recuperação sobrando`}
        </span>
      </div>
      <RegenerateCodes action={regenerate} doneHref={doneHref} />
    </div>
  );
}
