import { z } from "zod";
import { managerEmail, managerName } from "./network";

/** D165 — who answers for an institution (coordenação or RH) or for a store (responsável). */
export const MANAGER_SCOPES = ["school", "partner"] as const;
export type ManagerScope = (typeof MANAGER_SCOPES)[number];

export const addManagerInput = z.object({ scope: z.enum(MANAGER_SCOPES), scopeId: z.uuid(), adminName: managerName("Informe o nome completo."), adminEmail: managerEmail });
