import { requireActor } from "@/modules/identity";
import { MemberForm, suggestedStudentValidity } from "@/modules/membership";
import { clientTerms } from "@/shared/domain/client-terms";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { createMemberAction } from "../actions";
import { kindToRegister, MEMBERS_HREF, memberArea, membersTitle } from "./copy";
import { KindChooser } from "./kind-chooser";

/** Stitch 11 — individual registration (US3.1 / US3.2). */
export async function NewMemberPage({ tipo }: { tipo: string | string[] | undefined }) {
  const actor = await requireActor("escola");
  const t = clientTerms(actor.profile.clientKind);
  const kind = kindToRegister(tipo, actor.profile.clientKind);
  if (!kind) return <KindChooser title="Cadastrar membro" base={`${MEMBERS_HREF}/novo`} terms={t} />;
  const copy = memberArea(kind, t);
  return (
    <div className="flex flex-col gap-6">
      <BackLink href={MEMBERS_HREF}>{membersTitle(t)}</BackLink>
      <PageHeader
        title={copy.newLabel}
        description={kind === "student" ? `O código da carteirinha sai na hora; o acesso do ${t.student} vem depois.` : `Cargo e setor aparecem só para a ${t.org}.`}
      />
      <MemberForm kind={kind} terms={t} action={createMemberAction} cancelHref={MEMBERS_HREF} {...(kind === "student" ? { suggestedValidity: suggestedStudentValidity() } : {})} />
    </div>
  );
}
