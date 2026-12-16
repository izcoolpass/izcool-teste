import { z } from "zod";
import { contrastRatio, isUsableSchoolAccent } from "@/shared/domain/color";
import { parseBrPhone } from "@/shared/domain/phone";

/** School configuration (plan Phase 6, PRD `/instituicao/configuracoes`, D91). Commercial settings stay with the platform. */

/** How a redemption records what the member saved (D15). */
export const VALUE_CAPTURE_MODES = ["estimated", "real"] as const;
export type ValueCaptureMode = (typeof VALUE_CAPTURE_MODES)[number];

/** Ready-made school colors; every one reaches 3:1 on white (unit-tested). */
export const BRAND_PRESETS = [
  { hex: "#C8102E", label: "Vermelho" },
  { hex: "#0B3D91", label: "Azul-marinho" },
  { hex: "#1B5E20", label: "Verde" },
  { hex: "#6A1B9A", label: "Roxo" },
  { hex: "#00695C", label: "Verde-petróleo" },
  { hex: "#B23C00", label: "Laranja-queimado" },
  { hex: "#212121", label: "Preto" },
] as const;

/** White text and the white logo tile sit on the school color, and the member code is written in it. */
export function brandContrast(hex: string): number | null {
  return /^#[0-9a-f]{6}$/i.test(hex) ? contrastRatio(hex, "#ffffff") : null;
}

export const schoolSettingsInput = z.object({
  brandColor: z
    .string()
    .trim()
    .regex(/^#[0-9a-f]{6}$/i, "Use uma cor no formato #RRGGBB.")
    .refine(isUsableSchoolAccent, "Cor clara demais: o nome em branco ficaria ilegível. Escolha um tom mais escuro.")
    .transform((v) => v.toUpperCase()),
  valueCaptureMode: z.enum(VALUE_CAPTURE_MODES, { error: "Escolha como registrar a economia." }),
  whatsapp: z
    .string()
    .trim()
    .transform((v, ctx) => {
      if (v === "") return null;
      const phone = parseBrPhone(v);
      if (!phone) ctx.addIssue({ code: "custom", message: "Informe um celular com DDD, como (11) 91234-5678." });
      return phone ?? z.NEVER;
    }),
  /** D150: promotion alerts per person per week, across all stores (the database caps it at 7 too). */
  /** D155: blank = keep the current cap (the field is disabled while the platform locks it). The database rejects a change while locked, and above the platform maximum. */
  weeklyPushCap: z.string().trim().regex(/^[0-7]?$/, "Informe um número de 0 a 7.").transform((v) => (v === "" ? undefined : Number(v))),
});
export type SchoolSettingsInput = z.output<typeof schoolSettingsInput>;

/** Logo uploads: re-encoded to a square WebP with transparency kept; SVG is never accepted. */
export const LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const LOGO_OUTPUT = 256;
export const LOGO_MIN_SOURCE = 64;

/** Inside the school's folder of the private bucket (the DB guard checks the folder). */
export function logoPath(schoolId: string, fileId: string): string {
  return `${schoolId}/${fileId}.webp`;
}

export { logoUrl } from "@/shared/domain/school-logo";

export const logoFileInput = z.object({ schoolId: z.uuid(), file: z.string().regex(/^[0-9a-f-]{36}\.webp$/) });
