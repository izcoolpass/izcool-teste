import { z } from "zod";

/** Member photo rules (US4.2/US4.3, D89). The photo is the only proof at the counter (D08). */

/** What the member may send; the server re-encodes everything into a 4:5 WebP. */
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const PHOTO_ACCEPT = ["image/jpeg", "image/png", "image/webp"] as const;
export const PHOTO_OUTPUT = { width: 800, height: 1000 } as const;
/** Below this the face is too small for an attendant to compare. */
export const PHOTO_MIN_SOURCE = { width: 320, height: 400 } as const;
/** D177 — an unsent draft is hidden after this and deleted (the sweep runs after uploads and daily). The DB trigger keeps its 5 days as a backstop. */
export const DRAFT_TTL_MINUTES = 10;

export { sniffImageType, type ImageType } from "@/shared/domain/image";

/**
 * D90 — the app's own address of a photo. The id never changes while the photo exists (a new photo
 * is a new row), so the browser may keep it; the route checks access on every request it does make.
 */
export function photoUrl(photoId: string): string {
  return `/api/fotos/${photoId}`;
}

/**
 * D90 — how long THIS browser may keep a photo it was allowed to see (`Cache-Control: private`,
 * never a shared cache). The cost: someone who loses access keeps what they already saw that long.
 */
export const PHOTO_BROWSER_CACHE_SECONDS = { approved: 24 * 60 * 60, pending: 6 * 60 * 60, draft: DRAFT_TTL_MINUTES * 60 } as const;
export type ViewablePhotoStatus = keyof typeof PHOTO_BROWSER_CACHE_SECONDS;

export const photoFileInput = z.object({ photoId: z.uuid() });

/** Where a photo file lives in the private bucket: always under the card it belongs to. */
export function photoPath(memberId: string, fileId: string): string {
  return `${memberId}/${fileId}.webp`;
}

/** The 8 reasons the school picks from (PRD §4.3); the DB CHECK lists the same keys. */
export const REJECTION_REASONS = [
  "rosto_nao_visivel",
  "foto_de_grupo",
  "oculos_escuros",
  "bone_ou_chapeu",
  "baixa_qualidade",
  "com_filtro",
  "conteudo_improprio",
  "nao_e_a_pessoa",
] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];

export const REJECTION_LABEL: Record<RejectionReason, string> = {
  rosto_nao_visivel: "Rosto não aparece bem",
  foto_de_grupo: "Foto com outras pessoas",
  oculos_escuros: "Óculos escuros",
  bone_ou_chapeu: "Boné ou chapéu",
  baixa_qualidade: "Foto escura, tremida ou sem foco",
  com_filtro: "Foto com filtro ou edição",
  conteudo_improprio: "Conteúdo impróprio",
  nao_e_a_pessoa: "Não é a pessoa da carteirinha",
};

/** What the member reads next to the reason: how to get it right next time. */
export const REJECTION_TIP: Record<RejectionReason, string> = {
  rosto_nao_visivel: "Centralize o rosto, de frente, sem nada cobrindo.",
  foto_de_grupo: "Envie uma foto só sua.",
  oculos_escuros: "Tire os óculos escuros. Óculos de grau podem ficar, sem reflexo.",
  bone_ou_chapeu: "Tire boné, chapéu ou capuz.",
  baixa_qualidade: "Procure um lugar claro e segure o celular firme.",
  com_filtro: "Use a foto original, sem filtro nem edição.",
  conteudo_improprio: "Envie uma foto simples do seu rosto, como num documento.",
  nao_e_a_pessoa: "A foto precisa ser de quem usa a carteirinha.",
};

export const submitPhotoInput = z.object({ photoId: z.uuid({ error: "Foto inválida." }) });

export const photoReviewInput = z.discriminatedUnion("decision", [
  z.object({ photoId: z.uuid(), decision: z.literal("approve") }),
  z.object({
    photoId: z.uuid(),
    decision: z.literal("reject"),
    reason: z.enum(REJECTION_REASONS, { error: "Escolha o motivo da recusa." }),
    note: z
      .string()
      .trim()
      .max(280, "Use no máximo 280 caracteres.")
      .transform((v) => (v === "" ? null : v)),
  }),
]);
export type PhotoReviewInput = z.infer<typeof photoReviewInput>;

/** `?page=` of the school's photo queue; anything odd falls back to the first page. */
export const photoQueueQuery = z.object({ page: z.coerce.number().int().min(1).max(10_000).catch(1) });
