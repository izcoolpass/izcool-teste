import { requireActor } from "@/modules/identity";
import { MemberForm, suggestedStudentValidity, type RegistrableKind } from "@/modules/membership";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { createMemberAction } from "../actions";
import { MEMBER_AREA } from "./copy";

/** Stitch 11 — individual registration (US3.1 / US3.2). */
export async function NewMemberPage({ kind }: { kind: RegistrableKind }) {
  await requireActor("escola");
  const copy = MEMBER_AREA[kind];
  return (
    <div className="flex flex-col gap-6">
      <BackLink href={copy.base}>{copy.title}</BackLink>
      <PageHeader
        title={copy.newLabel}
        description={kind === "student" ? "O código da carteirinha sai na hora; o acesso do aluno vem depois." : "Cargo e setor aparecem só para a escola."}
      />
      <MemberForm kind={kind} action={createMemberAction} {...(kind === "student" ? { suggestedValidity: suggestedStudentValidity() } : {})} />
    </div>
  );
}
