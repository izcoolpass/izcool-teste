import { z } from "zod";
import { adminPasswordSchema, reasonSchema } from "./support";

/** D157: "Ver como esta pessoa" — which account, which of its profiles (a signed-in profile key), why, and the admin's password. */
export const startViewSchema = z.object({
  accountId: z.uuid(),
  profileKey: z.string().trim().regex(/^[rcgd]:[0-9a-f-]{36}$/i, "Escolha um perfil."),
  reason: reasonSchema,
  adminPassword: adminPasswordSchema,
});

/** What the dialog offers: one option per viewable profile. */
export interface ViewableProfile {
  key: string;
  label: string;
}
