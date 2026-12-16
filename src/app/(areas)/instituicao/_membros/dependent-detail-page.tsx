import { notFound } from "next/navigation";
import { z } from "zod";
import { DependentBondCard, dependentBond, dependentsStaffActor, DependentStatusBadge } from "@/modules/dependents";
import { requireActor } from "@/modules/identity";
import { dependentMemberDetail, editHistory, MemberEditHistoryCard, memberUsage, MemberUsageCard } from "@/modules/membership";
import { Badge } from "@/shared/ui/badge";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { inviteDependentAccessAction, reactivateDependentAction, removeDependentAsStaffAction } from "../dependentes/actions";
import { PersonalDataCard } from "./detail-parts";
import { AccessBadge, PhotoBadge } from "./member-badges";

/** D144: one dependent of the viewer's school (another school's id is a 404, never a leak). */
export async function DependentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor("escola");
  const { schoolId } = dependentsStaffActor(actor);
  const id = z.uuid().safeParse((await params).id);
  if (!schoolId || !id.success) notFound();
  const viewer = { accountId: actor.accountId };
  const member = await dependentMemberDetail(viewer, schoolId, id.data);
  if (!member) notFound();
  const [bond, history, usage] = await Promise.all([
    dependentBond(viewer, schoolId, member.id),
    editHistory.forMember(viewer, member.id),
    memberUsage(viewer, schoolId, member.id),
  ]);
  if (!bond) notFound();

  return (
    <div className="flex flex-col gap-6">
      <BackLink href="/instituicao/dependentes">Dependentes</BackLink>
      <PageHeader
        title={member.fullName}
        description={
          <span className="flex flex-wrap gap-2">
            <Badge tone="info">Dependente</Badge>
            <DependentStatusBadge status={bond.status} />
            <PhotoBadge state={member.photo} />
            <AccessBadge activated={member.activated} />
          </span>
        }
      />
      <PersonalDataCard member={member} />
      <DependentBondCard bond={bond} memberId={member.id} name={member.fullName} kind={actor.profile.clientKind ?? "school"} remove={removeDependentAsStaffAction} reactivate={reactivateDependentAction} invite={inviteDependentAccessAction} />
      <MemberUsageCard usage={usage} />
      <MemberEditHistoryCard entries={history} />
    </div>
  );
}
