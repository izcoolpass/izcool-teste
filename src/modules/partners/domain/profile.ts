import { z } from "zod";
import { parseCnpj } from "@/shared/domain/cnpj";
import { parseBrl } from "@/shared/domain/money";
import { parseBrPhone } from "@/shared/domain/phone";
import { singleLineText, stripInvisible } from "@/shared/domain/text";

/** US6.3 — what a store owner edits about the store. Everything is validated again by the DB CHECKs. */

const line = (max: number, min = 0) => z.string().transform(singleLineText).pipe(z.string().min(min).max(max));
const optional = <T extends z.ZodType<string>>(schema: T) => z.union([z.literal(""), schema]).transform((v) => (v === "" ? null : v));

const phone = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (v === "") return null;
    const parsed = parseBrPhone(v);
    if (!parsed) ctx.addIssue({ code: "custom", message: "Informe um telefone com DDD, como (11) 91234-5678." });
    return parsed ?? z.NEVER;
  });

/** "@loja.da.esquina" or "loja.da.esquina" → "loja.da.esquina". */
const instagram = z
  .string()
  .trim()
  .transform((v) => v.replace(/^@/, ""))
  .pipe(z.union([z.literal(""), z.string().regex(/^[A-Za-z0-9._]{1,30}$/, "Use só letras, números, ponto e sublinhado (até 30).")]))
  .transform((v) => (v === "" ? null : v));

/** Only https links are kept: "loja.com.br" gets the scheme, "javascript:…" and "http:" are refused (V24). */
const website = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (v === "") return null;
    const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`;
    let url: URL;
    try {
      url = new URL(withScheme);
    } catch {
      ctx.addIssue({ code: "custom", message: "Informe um endereço válido, como loja.com.br." });
      return z.NEVER;
    }
    const bare = url.pathname === "/" && url.search === "" && url.hash === "";
    const text = stripInvisible(bare ? url.origin : url.toString());
    if (url.protocol !== "https:" || !/^https:\/\/[^\s]{3,200}$/.test(text)) {
      ctx.addIssue({ code: "custom", message: "Use um endereço seguro (https) de até 200 caracteres." });
      return z.NEVER;
    }
    return text;
  });

/** Average ticket in reais, 0,01 to 100.000,00 — the base of the estimated saving (D15, D104). */
export const AVG_TICKET_MAX_CENTS = 10_000_000;
const avgTicket = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (v === "") return null;
    const cents = parseBrl(v);
    if (cents === null || cents < 1 || cents > AVG_TICKET_MAX_CENTS) {
      ctx.addIssue({ code: "custom", message: "Informe um valor entre R$ 0,01 e R$ 100.000,00." });
      return z.NEVER;
    }
    return (cents / 100).toFixed(2);
  });

const cnpj = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (v === "") return null;
    const parsed = parseCnpj(v);
    if (!parsed) ctx.addIssue({ code: "custom", message: "CNPJ inválido. Confira os 14 números." });
    return parsed ?? z.NEVER;
  });

export const partnerProfileInput = z.object({
  tradeName: line(80, 2).pipe(z.string().min(2, "Use pelo menos 2 caracteres.")),
  legalName: optional(line(160)),
  cnpj,
  categoryId: z.string().regex(/^[a-z0-9_]{2,40}$/, "Escolha a categoria da loja."),
  description: z.string().transform((v) => stripInvisible(v).trim()).pipe(z.string().max(600, "Use até 600 caracteres.")).transform((v) => (v === "" ? null : v)),
  phone,
  whatsapp: phone,
  instagram,
  website,
  avgTicket,
});
export type PartnerProfileInput = z.output<typeof partnerProfileInput>;

/** The partner logo goes through the same server pipeline as the school logo (D91). */
export const PARTNER_LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const PARTNER_LOGO_OUTPUT = 256;
export const PARTNER_LOGO_MIN_SOURCE = 64;

export const partnerLogoPath = (partnerId: string, fileId: string) => `${partnerId}/${fileId}.webp`;
export const partnerLogoUrl = (path: string) => `/api/parceiros/${path}`;
export const partnerLogoFileInput = z.object({ partnerId: z.uuid(), file: z.string().regex(/^[0-9a-f-]{36}\.webp$/) });
