import { requireActor } from "@/modules/identity";
import { MemberForm, suggestedStudentValidity, type RegistrableKind } from "@/modules/membership";
import { clientTerms } from "@/shared/domain/client-terms";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { createMemberAction } from "../actions";
import { memberArea } from "./copy";

/** Stitch 11 — individual registration (US3.1 / US3.2). */
export async function NewMemberPage({ kind }: { kind: RegistrableKind }) {
  const actor = await requireActor("escola");
  const t = clientTerms(actor.profile.clientKind);
  const copy = memberArea(kind, t);
  return (
    <div className="flex flex-col gap-6">
      <BackLink href={copy.base}>{copy.title}</BackLink>
      <PageHeader
        title={copy.newLabel}
        description={kind === "student" ? `O código da carteirinha sai na hora; o acesso do ${t.student} vem depois.` : `Cargo e setor aparecem só para a ${t.org}.`}
      />
      <MemberForm kind={kind} terms={t} action={createMemberAction} cancelHref={copy.base} {...(kind === "student" ? { suggestedValidity: suggestedStudentValidity() } : {})} />
    </div>
  );
}
