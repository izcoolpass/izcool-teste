import { z } from "zod";
import { singleLineText } from "@/shared/domain/text";

/** US6.5 — attendants have no login: a 4-digit PIN at the counter identifies who registers a use (D14, V11). */

/** Easy-to-guess PINs are refused on the server: repeats, runs, and the most common choices. */
const COMMON = new Set(["1234", "4321", "1212", "2121", "1004", "2000", "2580", "0852", "6969", "1122", "2222", "1313"]);

export function weakPinReason(pin: string): string | null {
  if (!/^\d{4}$/.test(pin)) return "O PIN tem 4 números.";
  if (/^(\d)\1{3}$/.test(pin)) return "Evite números repetidos, como 1111.";
  const d = [...pin].map(Number);
  const step = d[1]! - d[0]!;
  if (Math.abs(step) === 1 && d.every((v, i) => i === 0 || v - d[i - 1]! === step)) return "Evite sequências, como 1234 ou 9876.";
  if (COMMON.has(pin)) return "Esse PIN é muito comum. Escolha outro.";
  return null;
}

const pin = z
  .string()
  .trim()
  .superRefine((v, ctx) => {
    const reason = weakPinReason(v);
    if (reason) ctx.addIssue({ code: "custom", message: reason });
  });

const displayName = z.string().transform(singleLineText).pipe(z.string().min(2, "Use de 2 a 60 caracteres.").max(60, "Use de 2 a 60 caracteres."));
const locationId = z.union([z.literal(""), z.uuid()]).transform((v) => (v === "" ? null : v));

export const createStaffInput = z.object({ displayName, locationId, pin });
export const updateStaffInput = z.object({ staffId: z.uuid(), displayName, locationId });
export const resetPinInput = z.object({ staffId: z.uuid(), pin });
export const showPinInput = z.object({ staffId: z.uuid() });
export const staffStatusInput = z.object({ staffId: z.uuid(), status: z.enum(["active", "suspended"]) });

export type CreateStaffInput = z.output<typeof createStaffInput>;
