import { z } from "zod";

/** D181 - the notices a network administrator may switch off. Platform notices and security alerts are not among them. */
export const NETWORK_NOTICE_PREFS = [
  { key: "unitStatus", label: "Instituição pausada, reativada ou encerrada" },
  { key: "capacity", label: "Limite de membros perto do fim" },
  { key: "monthlySummary", label: "Resumo do mês" },
] as const;

export type NetworkNoticePrefs = Record<(typeof NETWORK_NOTICE_PREFS)[number]["key"], boolean>;

/** No row in the database means everything on. */
export const ALL_NOTICES_ON: NetworkNoticePrefs = { unitStatus: true, capacity: true, monthlySummary: true };

export const ALWAYS_SENT_NOTE = "Comunicados da plataforma e avisos de segurança chegam sempre.";

const flag = z.enum(["true", "false"], "Escolha ligado ou desligado.").transform((v) => v === "true");

/** The form sends each switch as "true" or "false"; anything else is refused. The network is never part of the input. */
export const networkNoticePrefsInput = z.object({ unitStatus: flag, capacity: flag, monthlySummary: flag });
