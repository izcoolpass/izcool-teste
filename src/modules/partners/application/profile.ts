import { RATE_LIMITS } from "@/modules/security";
import { sniffImageType } from "@/shared/domain/image";
import { DEMO_NO_UPLOAD } from "@/shared/domain/demo";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { PARTNER_LOGO_MAX_BYTES, partnerLogoFileInput, partnerLogoPath, partnerProfileInput } from "../domain/profile";
import { overBudget, ownerOf } from "./guards";
import type { PartnerActor, PartnersDeps } from "./ports";

const logoError = (message: string) => fail("VALIDATION_FAILED", { message, fields: { logo: [message] } });

/** US6.3 — the store profile. The CNPJ is set once (DB trigger); everything is audited. */
export async function updatePartnerProfile(deps: PartnersDeps, actor: PartnerActor, raw: Record<string, string>): Promise<Result<{ saved: true }>> {
  const who = await ownerOf(deps, actor);
  if (!who.success) return who;
  const parsed = partnerProfileInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const outcome = await deps.profile.update(who.data, parsed.data);
  if (outcome === "not_found") return fail("NOT_FOUND");
  if (outcome === "ok") return ok({ saved: true });
  return fail("CONFLICT", { message: "Este CNPJ já está cadastrado em outra loja.", fields: outcome.conflict });
}

/** The logo goes through the server pipeline: bytes sniffed, re-encoded to WebP, no metadata (V16). */
export async function uploadPartnerLogo(deps: PartnersDeps, actor: PartnerActor, bytes: Uint8Array): Promise<Result<{ saved: true }>> {
  if (deps.demo) return logoError(DEMO_NO_UPLOAD); // D121: refused before the limiter, the sniffing and any storage (the action has already read the file)
  const who = await ownerOf(deps, actor);
  if (!who.success) return who;
  if (bytes.length === 0) return logoError("Escolha o arquivo do logo.");
  if (bytes.length > PARTNER_LOGO_MAX_BYTES) return logoError("Arquivo grande demais. O limite é 2 MB.");
  if (!sniffImageType(bytes)) return logoError("Formato não aceito. Envie o logo em PNG, JPG ou WebP.");
  const image = await deps.images.logo(bytes);
  if (image === "unreadable") return logoError("Não conseguimos abrir este arquivo. Exporte o logo de novo em PNG.");
  if (image === "too_small") return logoError("Logo pequeno demais. Use uma imagem com pelo menos 64 × 64 pixels.");

  const path = partnerLogoPath(who.data.partnerId, deps.newId());
  let outcome: { previous: string | null } | "not_found";
  try {
    outcome = await deps.profile.setLogo(who.data, path, () => deps.logoFiles.put(path, image.webp));
  } catch (error) {
    await deps.logoFiles.remove([path]).catch(() => undefined);
    throw error;
  }
  if (outcome === "not_found") return fail("NOT_FOUND");
  if (outcome.previous) await deps.logoFiles.remove([outcome.previous]).catch(() => undefined);
  return ok({ saved: true });
}

export async function removePartnerLogo(deps: PartnersDeps, actor: PartnerActor): Promise<Result<{ saved: true }>> {
  const who = await ownerOf(deps, actor);
  if (!who.success) return who;
  const outcome = await deps.profile.setLogo(who.data, null, async () => undefined);
  if (outcome === "not_found") return fail("NOT_FOUND");
  if (outcome.previous) await deps.logoFiles.remove([outcome.previous]).catch(() => undefined);
  return ok({ saved: true });
}

/**
 * The bytes behind `/api/parceiros/<store>/<file>`: only the CURRENT logo of a store the viewer may
 * read (RLS). Anything else is NOT_FOUND, like an address that does not exist.
 */
export async function partnerLogoFile(
  deps: Pick<PartnersDeps, "profile" | "logoFiles" | "limiter" | "events">,
  viewer: { accountId: string; requestIp: string | null },
  raw: { partnerId: string; file: string },
): Promise<Result<{ webp: Uint8Array<ArrayBuffer> }>> {
  const parsed = partnerLogoFileInput.safeParse(raw);
  if (!parsed.success) return fail("NOT_FOUND");
  const path = `${parsed.data.partnerId}/${parsed.data.file}`;
  const [blocked, current] = await Promise.all([
    overBudget(deps, "partner_logo_view", [{ rule: RATE_LIMITS.partnerLogoViewAccount, key: viewer.accountId }], viewer),
    deps.profile.isCurrentLogo(viewer, parsed.data.partnerId, path),
  ]);
  if (blocked) return blocked;
  if (!current) return fail("NOT_FOUND");
  const webp = await deps.logoFiles.read(path);
  return webp ? ok({ webp }) : fail("NOT_FOUND");
}
