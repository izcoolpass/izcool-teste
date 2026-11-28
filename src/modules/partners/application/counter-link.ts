import { formatAccessCode } from "@/shared/domain/counter-access";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { accessCodeInput, CODE_ATTEMPTS, revokeDeviceInput } from "../domain/counter-link";
import { ownerOf } from "./guards";
import type { PartnerActor, PartnersDeps } from "./ports";

/**
 * D139 — the owner's use cases for the counter link. Each one goes through `ownerOf` (the store comes
 * from the profile, never from input; the write budget applies) and is ONE transaction with its audit row.
 */

const NO_LINK = "Esta loja não tem um link do balcão ativo.";

/** A link per store. Creating one when it exists is a conflict, not a second link. */
export async function createCounterLink(deps: PartnersDeps, actor: PartnerActor): Promise<Result<{ created: true }>> {
  const who = await ownerOf(deps, actor);
  if (!who.success) return who;
  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt += 1) {
    const outcome = await deps.counterLinks.create(who.data, deps.newLinkCode());
    if (outcome === "exists") return fail("CONFLICT", { message: "Esta loja já tem um link do balcão." });
    if (outcome !== "code_taken") return ok({ created: true });
  }
  return fail("INTERNAL", { message: "Não foi possível criar o link. Tente de novo." });
}

/** The old link stops opening and every device on it is switched off, in the same transaction that opens the new one. */
export async function rotateCounterLink(deps: PartnersDeps, actor: PartnerActor): Promise<Result<{ rotated: true }>> {
  const who = await ownerOf(deps, actor);
  if (!who.success) return who;
  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt += 1) {
    const outcome = await deps.counterLinks.rotate(who.data, deps.newLinkCode());
    if (outcome === "no_link") return fail("NOT_FOUND", { message: NO_LINK });
    if (outcome !== "code_taken") return ok({ rotated: true });
  }
  return fail("INTERNAL", { message: "Não foi possível trocar o link. Tente de novo." });
}

/**
 * A new personal code for one attendant. The code is returned ONCE, formatted `XXXX-XXXX`; only its
 * HMAC(store ‖ code) is kept. The previous code and the attendant's devices stop working.
 */
export async function generateAccessCode(deps: PartnersDeps, actor: PartnerActor, raw: Record<string, string>): Promise<Result<{ code: string }>> {
  const who = await ownerOf(deps, actor);
  if (!who.success) return who;
  const parsed = accessCodeInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt += 1) {
    const code = deps.newAccessCode();
    const outcome = await deps.counterLinks.setAccessCode(who.data, parsed.data.staffId, deps.accessCodeDigest(who.data.partnerId, code));
    if (outcome === "not_found") return fail("NOT_FOUND", { message: "Atendente não encontrado." });
    if (outcome === "ok") return ok({ code: formatAccessCode(code) });
  }
  return fail("INTERNAL", { message: "Não foi possível gerar o código. Tente de novo." });
}

export async function revokeCounterDevice(deps: PartnersDeps, actor: PartnerActor, raw: Record<string, string>): Promise<Result<{ revoked: true }>> {
  const who = await ownerOf(deps, actor);
  if (!who.success) return who;
  const parsed = revokeDeviceInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const outcome = await deps.counterLinks.revokeDevice(who.data, parsed.data.staffId, parsed.data.deviceId);
  return outcome === "ok" ? ok({ revoked: true }) : fail("NOT_FOUND", { message: "Este aparelho já foi desligado." });
}
