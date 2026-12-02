import { CreditCard, MessageCircle } from "lucide-react";
import type { Metadata } from "next";
import { requireActor } from "@/modules/identity";
import { CardNotice, memberCard, memberSelf, SavedCardWriter } from "@/modules/membership";
import { clientTerms, type ClientTerms } from "@/shared/domain/client-terms";
import { whatsappLink } from "@/shared/domain/phone";
import { buttonVariants } from "@/shared/ui/button-variants";
import { cn } from "@/shared/ui/cn";
import { formatDate } from "@/shared/ui/format";
import { InstallAppPrompt } from "@/shared/ui/install/install-app-prompt";
import { EmptyState } from "@/shared/ui/feedback";
import { CARD_STATUS, MemberCard } from "@/shared/ui/member-card";
import { PageHeader } from "@/shared/ui/navigation";
import { wardFirstName } from "./_copy";

export const metadata: Metadata = { title: "Carteirinha" };

const roles = (t: ClientTerms) => ({
  student: { label: t.Student, title: t.kind === "school" ? "Carteirinha de estudante" : `Carteirinha de ${t.student}` },
  employee: { label: t.Employee, title: `Carteirinha de ${t.employee}` },
  dependent: { label: "Dependente", title: "Carteirinha de dependente" },
});
const day = (iso: string) => iso.split("-").reverse().join("/");

/** US4.1 — the white-label card of the active profile, always shown with its status (D89). */
export default async function CardHome() {
  const actor = await requireActor("membro");
  const { memberId } = memberSelf(actor);
  const child = wardFirstName(actor);
  const t = clientTerms(actor.profile.clientKind);
  const card = memberId ? await memberCard({ accountId: actor.accountId }, memberId) : null;

  if (!card) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Carteirinha" />
        {actor.impersonation ? null : <SavedCardWriter card={null} />}
        <EmptyState icon={<CreditCard />} title="Carteirinha indisponível" reason={`Não encontramos a carteirinha deste perfil. Troque de perfil ou fale com a ${t.org}.`} />
      </div>
    );
  }

  const role = roles(t)[card.kind];
  const validUntil = card.validUntil ? day(card.validUntil) : null;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Carteirinha"
        description={child ? `Mostre esta tela ou diga o código de ${child} no balcão. O atendente confere a foto.` : "Mostre esta tela ou diga o seu código no balcão. O atendente confere a foto."}
      />
      <CardNotice state={card.state} ward={child} org={t.org} />
      <MemberCard
        className="mx-auto"
        status={card.state}
        title={role.title}
        school={{ name: card.schoolName, accentColor: card.brandColor, logoUrl: card.schoolLogoUrl }}
        member={{ fullName: card.fullName, roleLabel: role.label, memberCode: card.memberCode, maskedCpf: card.cpfMasked, validUntil }}
        photoUrl={card.photoUrl}
        photoDate={card.photoApprovedAt ? formatDate(card.photoApprovedAt) : null}
      />
      {/* D93: the copy shown without internet — no photo, no CPF. */}
      {/* D157: never store the person's card in the admin's browser. */}
      {actor.impersonation ? null : (
        <SavedCardWriter
          card={{ title: role.title, fullName: card.fullName, schoolName: card.schoolName, brandColor: card.brandColor, memberCode: card.memberCode, validUntil, status: CARD_STATUS[card.state] }}
        />
      )}
      <InstallAppPrompt />
      {card.schoolWhatsapp ? (
        <a href={whatsappLink(card.schoolWhatsapp)} className={cn(buttonVariants({ variant: "secondary" }), "mx-auto")} target="_blank" rel="noopener noreferrer">
          <MessageCircle aria-hidden />
          Falar com a {t.org} no WhatsApp
        </a>
      ) : null}
    </div>
  );
}
