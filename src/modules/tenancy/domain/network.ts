import { z } from "zod";
import { singleLineText } from "@/shared/domain/text";
import { EDIT_REASON_MAX, EDIT_REASON_MIN } from "./school-edit";

export { slugify } from "./school";

const name = (message: string) => z.string().transform(singleLineText).pipe(z.string().min(3, message).max(120, "Use no máximo 120 caracteres."));
const email = z.string().trim().toLowerCase().max(254).pipe(z.email("Informe um e-mail válido."));
const reason = z.string().trim().min(EDIT_REASON_MIN, `Explique o motivo (mínimo ${EDIT_REASON_MIN} caracteres).`).max(EDIT_REASON_MAX, `Use no máximo ${EDIT_REASON_MAX} caracteres.`);

const slug = z
  .string()
  .trim()
  .toLowerCase()
  .max(60, "Use no máximo 60 caracteres.")
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use letras minúsculas, números e hífens.");

export const NETWORK_STATUS_LABEL = { active: "Ativa", suspended: "Suspensa", cancelled: "Cancelada" } as const;

/** D146 — a network and its first administrator, created together. */
export const createNetworkInput = z.object({
  name: name("Use pelo menos 3 caracteres."),
  slug,
  adminName: name("Informe o nome completo."),
  adminEmail: email,
});
export type CreateNetworkInput = z.output<typeof createNetworkInput>;

export const renameNetworkInput = z.object({ networkId: z.uuid(), name: name("Use pelo menos 3 caracteres."), reason });
export const addNetworkAdminInput = z.object({ networkId: z.uuid(), adminName: name("Informe o nome completo."), adminEmail: email });
export const networkAdminTarget = z.object({ networkId: z.uuid(), accountId: z.uuid() });
export const correctNetworkAdminEmailInput = networkAdminTarget.extend({ email });
export const removeNetworkAdminInput = networkAdminTarget.extend({ reason });
