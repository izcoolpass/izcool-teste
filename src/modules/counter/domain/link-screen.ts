import type { LinkRefusal, LinkRefusalReason } from "./link-refusal";

/**
 * D159 — what the counter link shows, and the heading of each refusal. Pure: the page and the forms only render it.
 * A device that must be released again (never released, disconnected, idle for 30 days, released by the old
 * personal code) always lands on the store code form, with the reason on top when there is one.
 */
export type LinkScreen =
  | { kind: "closed"; refusal: Extract<LinkRefusal, { reason: "link_unknown" | "store_paused" }> }
  | { kind: "pin" }
  | { kind: "code"; notice: LinkRefusal | null };

export type DeviceStatus = "none" | "enrolled" | "not_enrolled" | "revoked" | "expired";

export function linkScreen(closed: Extract<LinkRefusal, { reason: "link_unknown" | "store_paused" }> | null, device: DeviceStatus | null): LinkScreen {
  if (closed || device === null) return { kind: "closed", refusal: closed ?? { reason: "link_unknown" } };
  if (device === "enrolled") return { kind: "pin" };
  if (device === "revoked") return { kind: "code", notice: { reason: "device_revoked" } };
  if (device === "expired") return { kind: "code", notice: { reason: "device_expired" } };
  if (device === "not_enrolled") return { kind: "code", notice: { reason: "device_not_enrolled" } };
  return { kind: "code", notice: null };
}

const TITLE: Record<LinkRefusalReason, string> = {
  link_unknown: "Link trocado ou inexistente",
  store_paused: "Balcão pausado",
  device_not_enrolled: "Aparelho ainda não liberado",
  device_revoked: "Aparelho desconectado",
  device_expired: "Aparelho desconectado por falta de uso",
  wrong_store_code: "Código da loja incorreto",
  store_code_locked: "Código bloqueado por alguns minutos",
  wrong_pin: "PIN incorreto",
  pin_locked: "PIN bloqueado por alguns minutos",
};

export const refusalTitle = (r: LinkRefusal): string => TITLE[r.reason];

/** A lock or a pause is a wait, not a mistake: amber instead of red. */
export const refusalTone = (r: LinkRefusal): "warning" | "danger" =>
  r.reason === "store_code_locked" || r.reason === "pin_locked" || r.reason === "store_paused" ? "warning" : "danger";
