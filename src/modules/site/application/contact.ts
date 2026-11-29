import { z } from "zod";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import type { RateCheck, RateLimiter, RateRule, SecurityEventSink } from "@/modules/security";
import { CONTACT_EMAIL } from "../domain/links";

/** Rules of the contact form (D124). Public form: the strictest limits in the system, per address and per e-mail typed. */
export const CONTACT_RATE: { ip: RateRule; email: RateRule; global: RateRule } = {
  ip: { bucket: "site_contact.ip", limit: 5, windowSeconds: 3600 },
  email: { bucket: "site_contact.email", limit: 3, windowSeconds: 3600 },
  global: { bucket: "site_contact.global", limit: 100, windowSeconds: 24 * 3600 },
};

const clean = (max: number) => z.string().trim().max(max, `Use até ${max} caracteres.`);

export const contactSchema = z.object({
  name: clean(100).min(2, "Informe o seu nome."),
  school: clean(120).min(2, "Informe o nome da instituição."),
  city: clean(80).min(2, "Informe a cidade."),
  email: z.string().trim().toLowerCase().min(1, "Informe o seu e-mail.").max(160, "Use até 160 caracteres.").pipe(z.email("Informe um e-mail válido.")),
  // Brazilian numbers: 10 or 11 digits, with or without the country code.
  whatsapp: z
    .string()
    .trim()
    .min(1, "Informe o seu WhatsApp.")
    .transform((v) => v.replace(/\D/g, ""))
    .pipe(z.string().regex(/^(55)?[1-9]\d{9,10}$/, "Informe o WhatsApp com DDD.")),
  message: z.string().trim().max(1000, "Use até 1000 caracteres.").default(""),
  consent: z.literal(true, { error: "Marque a caixa para receber o nosso contato." }),
});
export type ContactInput = z.infer<typeof contactSchema>;

export interface ContactNotice {
  payload: { kind: "site_contact"; to: string; replyTo: string; data: Record<string, string> };
  /** Stable for the same person and text within the hour: a double click sends one mail. */
  dedupeSeed: string;
}

export interface ContactDeps {
  limiter: RateLimiter;
  events: SecurityEventSink;
  /** Puts the notice in the mail outbox. Resolves false when the same message was already queued. */
  queue: (notice: ContactNotice) => Promise<boolean>;
  /** D121: the demo sends no mail. */
  demo: boolean;
}

export interface ContactRequest {
  ip: string | null;
}

export interface RawContact {
  name: string;
  school: string;
  city: string;
  email: string;
  whatsapp: string;
  message: string;
  consent: boolean;
  /** Honeypot: a field people never see. Filled = a bot. */
  website: string;
}

/**
 * The contact form of the marketing site: validate, rate-limit, queue one mail to the team (reply-to is the
 * visitor). Never logs what the visitor typed; a bot that fills the honeypot is told it worked and nothing is sent.
 */
export async function sendContact(deps: ContactDeps, raw: RawContact, request: ContactRequest): Promise<Result<{ sent: true }>> {
  if (raw.website.trim() !== "") return ok({ sent: true });
  if (deps.demo) return fail("UNAVAILABLE", { message: "Esta demonstração não envia mensagens. Escreva para a gente pelo site oficial." });

  const parsed = contactSchema.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const input = parsed.data;

  const checks: RateCheck[] = [
    { rule: CONTACT_RATE.email, key: input.email },
    { rule: CONTACT_RATE.global, key: "all" },
  ];
  if (request.ip) checks.unshift({ rule: CONTACT_RATE.ip, key: request.ip });
  const verdict = await deps.limiter.hit(checks);
  if (!verdict.allowed) {
    // The event names no field, so it carries no personal data.
    await deps.events.record({ kind: "rate_limit.site_contact", severity: "warning", statusCode: 429, ip: request.ip, path: "/contato" });
    return fail("RATE_LIMITED", {
      message: `Recebemos mensagens demais por aqui. Tente de novo mais tarde ou escreva para ${CONTACT_EMAIL}.`,
      retryAfterSeconds: verdict.retryAfterSeconds,
    });
  }

  await deps.queue({
    payload: {
      kind: "site_contact",
      to: CONTACT_EMAIL,
      replyTo: input.email,
      data: { name: input.name, school: input.school, city: input.city, email: input.email, whatsapp: input.whatsapp, message: input.message },
    },
    dedupeSeed: `${input.email}|${input.message}|${input.school}`,
  });
  return ok({ sent: true });
}
