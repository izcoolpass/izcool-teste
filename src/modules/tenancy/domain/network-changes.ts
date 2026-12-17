import { toChangeEntry, type ChangeEntry, type ChangeSpec } from "@/shared/domain/change-history";
import { toSchoolEditEntry } from "./school-edit";

/** D181 - one audited change of the network or of one of its units. */
export interface NetworkChange {
  id: string;
  at: string;
  action: string;
  actorName: string | null;
  schoolName: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
}

/** D181 - "Mudanças recentes" of a network: its own audit actions, and the status or data edits of its institutions. */
const NETWORK_SPEC: ChangeSpec = {
  titles: {
    "network.create": "Rede cadastrada",
    "network.rename": "Rede renomeada",
    "network.admin_add": "Administrador adicionado",
    "network.admin_remove": "Administrador removido",
    "network.admin_email": "E-mail de administrador corrigido",
    "network.invite_resend": "Convite reenviado",
    "network.invite_revoke": "Convite cancelado",
    "network.admin_invite": "Administrador convidado",
    "network.admin_accept": "Convite de administração aceito",
    "network.admin_decline": "Convite de administração recusado",
    "network.admin_invite_resend": "Convite reenviado",
    "network.admin_invite_revoke": "Convite cancelado",
  },
  labels: { name: "Nome", slug: "Identificador" },
  personal: new Set(),
};

/** One audit row as a line of the card: the institution named in the title, the author by name (never an e-mail). */
export function toNetworkChangeEntry(r: NetworkChange): ChangeEntry {
  const record = { id: r.id, at: r.at, action: r.action, actorName: r.actorName, before: r.before, after: r.after, reason: r.reason };
  const base = r.action.startsWith("network.") ? toChangeEntry(record, NETWORK_SPEC) : toSchoolEditEntry(record);
  return { ...base, title: r.schoolName ? `${base.title}: ${r.schoolName}` : base.title, author: r.actorName ?? "pessoa removida" };
}
