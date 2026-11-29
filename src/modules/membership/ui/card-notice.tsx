import { Alert, type AlertTone } from "@/shared/ui/alert";
import { ButtonLink } from "@/shared/ui/button-link";
import type { CardState } from "../domain/card";

const notice = (org: string): Record<Exclude<CardState, "active">, { tone: AlertTone; title: string; body: string; photoAction?: string }> => ({
  photo_missing: {
    tone: "info",
    title: "Envie sua foto para usar os descontos",
    body: `O atendente confere a foto no balcão. Depois que a ${org} aprovar, a carteirinha fica liberada.`,
    photoAction: "Enviar foto",
  },
  photo_pending: {
    tone: "warning",
    title: `Sua foto está com a ${org}`,
    body: `Os descontos ficam liberados assim que a ${org} aprovar a foto. A resposta aparece aqui.`,
  },
  photo_rejected: {
    tone: "danger",
    title: `A ${org} recusou sua foto`,
    body: "Veja o motivo e como tirar a foto certa, e envie outra.",
    photoAction: "Ver motivo e enviar outra",
  },
  suspended: { tone: "warning", title: "Carteirinha suspensa", body: `Os descontos estão pausados. Fale com a ${org} para saber o motivo.` },
  expired: { tone: "danger", title: "Carteirinha vencida", body: `A validade terminou. Fale com a ${org} para renovar.` },
  cancelled: { tone: "neutral", title: "Carteirinha cancelada", body: "Esta carteirinha não dá mais acesso aos descontos." },
  graduated: { tone: "neutral", title: "Carteirinha encerrada", body: "O curso terminou, então a carteirinha não dá mais acesso aos descontos." },
  dismissed: { tone: "neutral", title: "Carteirinha encerrada", body: `O vínculo com a ${org} terminou, então a carteirinha não dá mais acesso aos descontos.` },
});

/** Under a guardian profile (D134) the photo notices name the child instead of "sua foto". */
const wardTitles = (org: string): Partial<Record<Exclude<CardState, "active">, (ward: string) => string>> => ({
  photo_missing: (w) => `Envie a foto de ${w} para usar os descontos`,
  photo_pending: (w) => `A foto de ${w} está com a ${org}`,
  photo_rejected: (w) => `A ${org} recusou a foto de ${w}`,
});

/** What the card's state means for the member, and the next step when there is one (D89). `ward`: the child's first name for a guardian. */
/** `org`: "escola" or "empresa" (D143). */
export function CardNotice({ state, ward = null, org = "escola" }: { state: CardState; ward?: string | null; org?: string }) {
  if (state === "active") return null;
  const base = notice(org)[state];
  const wardTitle = ward ? wardTitles(org)[state] : undefined;
  const n = wardTitle && ward ? { ...base, title: wardTitle(ward) } : base;
  return (
    <Alert
      tone={n.tone}
      title={n.title}
      action={n.photoAction ? <ButtonLink href="/carteirinha/foto" size="sm">{n.photoAction}</ButtonLink> : undefined}
    >
      {n.body}
    </Alert>
  );
}
