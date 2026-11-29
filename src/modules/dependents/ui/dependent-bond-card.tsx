import type { Route } from "next";
import Link from "next/link";
import { clientTerms, memberKindWord, type ClientKind } from "@/shared/domain/client-terms";
import { Card, CardHeader } from "@/shared/ui/card";
import type { FormState } from "@/shared/ui/form-status";
import { formatDate } from "@/shared/ui/format";
import { relationshipText } from "../domain/dependent";
import type { DependentBond } from "../infrastructure/dependent-detail-queries";
import { InviteDependentAccessButton, ReactivateDependentButton } from "./dependent-access-actions";
import { RemoveDependentButton } from "./remove-dependent-button";

const HOLDER_BASE = { student: "/escola/alunos", employee: "/escola/funcionarios" } as const;

/** D144 — "Vínculo de dependente": who the holder is, how they are related, the slot and the CPF lock, plus the way to remove. */
export function DependentBondCard({ bond, memberId, name, kind, remove, reactivate, invite }: {
  bond: DependentBond;
  memberId: string;
  name: string;
  kind: ClientKind;
  remove: (state: FormState, data: FormData) => Promise<FormState>;
  reactivate: (state: FormState, data: FormData) => Promise<FormState>;
  invite: (state: FormState, data: FormData) => Promise<FormState>;
}) {
  const t = clientTerms(kind);
  const rows: ReadonlyArray<[string, React.ReactNode]> = [
    ["Titular", (
      <Link key="holder" href={`${HOLDER_BASE[bond.holderKind]}/${bond.holderId}` as Route} className="inline-flex min-h-11 items-center text-brand-text underline-offset-4 hover:underline">
        {bond.holderName} <span className="ml-1 font-normal text-muted-foreground">({memberKindWord(t, bond.holderKind)})</span>
      </Link>
    )],
    ["Parentesco", relationshipText(bond.relationship, bond.relationshipNote)],
    ["Dependente desde", bond.approvedAt ? formatDate(bond.approvedAt) : null],
    ["Vaga", `${bond.slotType === "paid" ? "Paga" : "Grátis"} (vaga ${bond.slotIndex})`],
    ["Vaga travada até", bond.cpfLockedUntil ? `${formatDate(bond.cpfLockedUntil)}${bond.cpfLocked ? "" : " (a trava já terminou)"}` : null],
  ];
  const approved = bond.status === "approved" && !bond.ownHousehold;
  const canReactivate = approved && bond.memberStatus === "suspended" && bond.holderStatus === "active";
  const canInvite = approved && bond.adult && !bond.hasLogin;
  return (
    <Card aria-labelledby="vinculo-dependente">
      <CardHeader id="vinculo-dependente" title="Vínculo de dependente" />
      <dl className="grid gap-3 text-body-md sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="font-semibold">{v ?? "—"}</dd>
          </div>
        ))}
      </dl>
      {canReactivate ? (
        <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4">
          <p className="text-body-md text-muted-foreground">Foi suspenso junto com o titular e só volta por decisão da {t.staff}.</p>
          <ReactivateDependentButton memberId={memberId} action={reactivate} />
        </div>
      ) : null}
      {canInvite ? (
        <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4">
          <p className="text-body-md text-muted-foreground">Tem 18 anos ou mais e ainda não tem acesso próprio. O convite vai para o e-mail que você digitar.</p>
          <div><InviteDependentAccessButton memberId={memberId} name={name} action={invite} /></div>
        </div>
      ) : null}
      {approved ? (
        <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4">
          <p className="text-body-md text-muted-foreground">Remover exige um motivo. A vaga continua travada até o fim dos 6 meses da aprovação.</p>
          <div><RemoveDependentButton memberId={memberId} name={name} action={remove} /></div>
        </div>
      ) : null}
      {bond.ownHousehold ? <p className="mt-4 text-label-sm text-muted-foreground">Envolve a sua própria família: outra pessoa decide sobre este vínculo.</p> : null}
    </Card>
  );
}
