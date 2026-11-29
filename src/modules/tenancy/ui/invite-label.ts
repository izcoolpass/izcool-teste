import type { BadgeTone } from "@/shared/ui/badge";
import type { InviteStatus } from "../application/read-models";

/** The delivery state of an invite, as the super admin sees it next to the invited person. */
export const INVITE_LABEL: Record<InviteStatus["status"], { text: string; tone: BadgeTone }> = {
  pending: { text: "Convite na fila de envio", tone: "info" },
  sent: { text: "Convite enviado", tone: "success" },
  failed: { text: "Convite não entregue", tone: "danger" },
  dead: { text: "Convite não entregue", tone: "danger" },
};
