import { formatWait, RATE_LIMITS } from "@/modules/security";
import { sniffImageType } from "@/shared/domain/image";
import { DEMO_NO_UPLOAD } from "@/shared/domain/demo";
import { clientTerms } from "@/shared/domain/client-terms";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { LOGO_MAX_BYTES, logoFileInput, logoPath, schoolSettingsInput } from "../domain/settings";
import type { SettingsActor, SettingsDeps, SettingsEditor } from "./settings-ports";

const logoError = (message: string) => fail("VALIDATION_FAILED", { message, fields: { logo: [message] } });

/** The coordinator of the active school, within the settings rate limit. */
async function editor(deps: Pick<SettingsDeps, "limiter" | "events">, actor: SettingsActor): Promise<Result<SettingsEditor>> {
  if (!actor.schoolId || !actor.isCoordinator) return fail("FORBIDDEN", { message: `Só ${clientTerms(actor.clientKind).theAdmin} altera as configurações.` });
  const verdict = await deps.limiter.hit([{ rule: RATE_LIMITS.schoolSettingsAccount, key: actor.accountId }]);
  if (!verdict.allowed) {
    await deps.events.record({
      kind: "rate_limit.school_settings", severity: "warning", statusCode: 429, actorAccountId: actor.accountId, schoolId: actor.schoolId, ip: actor.requestIp,
    });
    return fail("RATE_LIMITED", {
      message: `Muitas alterações seguidas. Aguarde ${formatWait(verdict.retryAfterSeconds)} e tente de novo.`,
      retryAfterSeconds: verdict.retryAfterSeconds,
    });
  }
  return ok({ ...actor, schoolId: actor.schoolId });
}

/** D91 — color (≥3:1 on white), value capture mode and WhatsApp of the coordinator's own school. Audited. */
export async function updateSchoolSettings(deps: SettingsDeps, actor: SettingsActor, raw: Record<string, string>): Promise<Result<{ saved: true }>> {
  const who = await editor(deps, actor);
  if (!who.success) return who;
  const parsed = schoolSettingsInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const outcome = await deps.settings.update(who.data, parsed.data);
  return outcome === "ok" ? ok({ saved: true }) : fail("NOT_FOUND");
}

/** D91 — the logo goes through the server pipeline: bytes sniffed, re-encoded to WebP, no metadata. */
export async function uploadSchoolLogo(deps: SettingsDeps, actor: SettingsActor, bytes: Uint8Array): Promise<Result<{ saved: true }>> {
  if (deps.demo) return logoError(DEMO_NO_UPLOAD); // D121: refused before the limiter, the sniffing and any storage (the action has already read the file)
  const who = await editor(deps, actor);
  if (!who.success) return who;
  if (bytes.length === 0) return logoError("Escolha o arquivo do logo.");
  if (bytes.length > LOGO_MAX_BYTES) return logoError("Arquivo grande demais. O limite é 2 MB.");
  if (!sniffImageType(bytes)) return logoError("Formato não aceito. Envie o logo em PNG, JPG ou WebP.");
  const image = await deps.images.logo(bytes);
  if (image === "unreadable") return logoError("Não conseguimos abrir este arquivo. Exporte o logo de novo em PNG.");
  if (image === "too_small") return logoError("Logo pequeno demais. Use uma imagem com pelo menos 64 × 64 pixels.");

  const path = logoPath(who.data.schoolId, deps.newId());
  let outcome: { previous: string | null } | "not_found";
  try {
    outcome = await deps.settings.setLogo(who.data, path, () => deps.logoFiles.put(path, image.webp));
  } catch (error) {
    // The row rolled back; a file that did reach the bucket must not stay behind.
    await deps.logoFiles.remove([path]).catch(() => undefined);
    throw error;
  }
  if (outcome === "not_found") return fail("NOT_FOUND");
  if (outcome.previous) await deps.logoFiles.remove([outcome.previous]).catch(() => undefined);
  return ok({ saved: true });
}

/** Back to the initial letter on the card. Audited; the file is deleted after the commit. */
export async function removeSchoolLogo(deps: SettingsDeps, actor: SettingsActor): Promise<Result<{ saved: true }>> {
  const who = await editor(deps, actor);
  if (!who.success) return who;
  const outcome = await deps.settings.setLogo(who.data, null, async () => undefined);
  if (outcome === "not_found") return fail("NOT_FOUND");
  if (outcome.previous) await deps.logoFiles.remove([outcome.previous]).catch(() => undefined);
  return ok({ saved: true });
}

/**
 * The bytes behind `/api/logos/<school>/<file>`: only the CURRENT logo of a school the viewer may
 * read (RLS). Anything else is NOT_FOUND, like an address that does not exist.
 */
export async function logoFile(
  deps: Pick<SettingsDeps, "settings" | "logoFiles" | "limiter">,
  viewer: { accountId: string; requestIp: string | null },
  raw: { schoolId: string; file: string },
): Promise<Result<{ webp: Uint8Array<ArrayBuffer> }>> {
  const parsed = logoFileInput.safeParse(raw);
  if (!parsed.success) return fail("NOT_FOUND");
  const path = `${parsed.data.schoolId}/${parsed.data.file}`;
  const [verdict, current] = await Promise.all([
    deps.limiter.hit([{ rule: RATE_LIMITS.logoViewAccount, key: viewer.accountId }]),
    deps.settings.isCurrentLogo(viewer, parsed.data.schoolId, path),
  ]);
  if (!verdict.allowed) return fail("RATE_LIMITED", { retryAfterSeconds: verdict.retryAfterSeconds });
  if (!current) return fail("NOT_FOUND");
  const webp = await deps.logoFiles.read(path);
  return webp ? ok({ webp }) : fail("NOT_FOUND");
}
