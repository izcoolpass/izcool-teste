import { DEMO_EMAIL_ONLY, isDemoEmail } from "@/shared/domain/demo";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { addManagerInput } from "../domain/manager";
import { addNetworkAdminInput, correctNetworkAdminEmailInput, createNetworkInput, networkAdminTarget, removeNetworkAdminInput, renameNetworkInput } from "../domain/network";
import { correctInvitedEmail } from "./email-correction";
import type { AdminAccount, NetworkDeps } from "./network-ports";
import type { TenancyActor } from "./ports";

const ALREADY_INVITED = "Já existe um convite esperando a resposta desta pessoa. Reenvie ou cancele o convite na lista.";
const SLUG_TAKEN = "Alguns dados já estão em uso por outra rede.";

/**
 * The administrator's account for a network: an existing one is reused (only an active account gets no
 * invite), a missing one is created in Auth UNCONFIRMED (idempotent) before the transaction. A suspended
 * account is refused; demo mode only accepts demo addresses (D121).
 */
async function prepareAdmin(deps: NetworkDeps, name: string, email: string): Promise<Result<AdminAccount>> {
  if (deps.demo && !isDemoEmail(email)) return fail("VALIDATION_FAILED", { message: DEMO_EMAIL_ONLY, fields: { adminEmail: [DEMO_EMAIL_ONLY] } });
  const existing = await deps.store.accountByEmail(email);
  if (existing?.status === "suspended") return fail("VALIDATION_FAILED", { fields: { adminEmail: ["Esta conta está suspensa. Use outro e-mail ou reative a conta."] } });
  const accountId = existing?.id ?? (await deps.authUsers.ensureUser(email, name));
  if (!accountId) return fail("UNAVAILABLE", { message: "Não foi possível preparar o acesso do administrador agora. Tente de novo em instantes." });
  return ok({ accountId, isNew: !existing, needsInvite: existing?.status !== "active" });
}

/** D146 — a network and its first administrator, born together in one transaction; the invite leaves by email after commit (D71). D175: an existing active account is invited and accepts at /convites. */
export async function createNetwork(deps: NetworkDeps, actor: TenancyActor, raw: Record<string, string>): Promise<Result<{ networkId: string }>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN");
  const parsed = createNetworkInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const input = parsed.data;
  const admin = await prepareAdmin(deps, input.adminName, input.adminEmail);
  if (!admin.success) return admin;

  const created = await deps.store.createNetwork(input, admin.data, actor);
  if ("conflicts" in created) return fail("CONFLICT", { message: SLUG_TAKEN, fields: created.conflicts });
  deps.outbox.deliverSoon();
  return ok(created);
}

/** D146 — another administrator for the network (new, invited or already active account). */
export async function addNetworkAdmin(deps: NetworkDeps, actor: TenancyActor, raw: Record<string, string>): Promise<Result<{ added: true }>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN");
  const parsed = addNetworkAdminInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const { networkId, adminName, adminEmail } = parsed.data;
  const admin = await prepareAdmin(deps, adminName, adminEmail);
  if (!admin.success) return admin;

  const outcome = await deps.store.addAdmin(networkId, { adminName, adminEmail }, admin.data, actor);
  if (outcome === "not_found") return fail("NOT_FOUND");
  if (outcome === "already_admin") return fail("VALIDATION_FAILED", { fields: { adminEmail: ["Esta pessoa já administra esta rede."] } });
  if (outcome === "already_invited") return fail("VALIDATION_FAILED", { fields: { adminEmail: [ALREADY_INVITED] } });
  deps.outbox.deliverSoon(); // the activation mail, or the role invitation of an active account (D175)
  return ok({ added: true });
}

/** D165 — another person in charge of an institution or a store (new, invited or already active account). */
export async function addManager(deps: NetworkDeps, actor: TenancyActor, raw: Record<string, string>): Promise<Result<{ added: true }>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN");
  const parsed = addManagerInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const { scope, scopeId, adminName, adminEmail } = parsed.data;
  const admin = await prepareAdmin(deps, adminName, adminEmail);
  if (!admin.success) return admin;
  const outcome = await deps.store.addManager(scope, scopeId, { name: adminName, email: adminEmail }, admin.data, actor);
  if (outcome === "not_found") return fail("NOT_FOUND");
  if (outcome === "already_admin") return fail("VALIDATION_FAILED", { fields: { adminEmail: ["Esta pessoa já tem este acesso."] } });
  if (outcome === "already_invited") return fail("VALIDATION_FAILED", { fields: { adminEmail: [ALREADY_INVITED] } });
  deps.outbox.deliverSoon(); // the activation mail, or the role invitation of an active account (D175)
  return ok({ added: true });
}

/** D146 — revokes one administrator's access; the last active administrator cannot be removed. */
export async function removeNetworkAdmin(deps: NetworkDeps, actor: TenancyActor, raw: Record<string, string>): Promise<Result<{ removed: true }>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN");
  const parsed = removeNetworkAdminInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const outcome = await deps.store.removeAdmin(parsed.data.networkId, parsed.data.accountId, parsed.data.reason, actor);
  if (outcome === "not_admin") return fail("NOT_FOUND", { message: "Esta pessoa não é administradora desta rede." });
  if (outcome === "last_admin") return fail("PRECONDITION_FAILED", { message: "Esta é a única pessoa com acesso ativo à rede. Adicione outra administradora antes de remover esta." });
  return ok({ removed: true });
}

/** D146 — renames the network (the identifier stays); the reason is audited with the old and new name. */
export async function renameNetwork(deps: NetworkDeps, actor: TenancyActor, raw: Record<string, string>): Promise<Result<{ renamed: true }>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN");
  const parsed = renameNetworkInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const outcome = await deps.store.renameNetwork(parsed.data.networkId, parsed.data.name, parsed.data.reason, actor);
  if (outcome === "not_found") return fail("NOT_FOUND");
  if (outcome === "unchanged") return fail("PRECONDITION_FAILED", { message: "Esse já é o nome da rede.", fields: { name: ["Esse já é o nome da rede."] } });
  return ok({ renamed: true });
}

/** Re-sends an administrator's invite by email (never shown on screen, D71). */
export async function resendNetworkAdminInvite(deps: NetworkDeps, actor: TenancyActor, raw: Record<string, string>): Promise<Result<{ queued: true }>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN");
  const parsed = networkAdminTarget.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const outcome = await deps.store.requeueInvite(parsed.data.networkId, parsed.data.accountId, actor);
  if (outcome === "not_invited") return fail("PRECONDITION_FAILED", { message: "Esta pessoa já ativou a conta. Ela pode usar \"Esqueci minha senha\"." });
  deps.outbox.deliverSoon();
  return ok({ queued: true });
}

/** D113 for networks — fixes a mistyped administrator e-mail before activation. */
export async function correctNetworkAdminEmail(deps: NetworkDeps, actor: TenancyActor, raw: Record<string, string>): Promise<Result<{ queued: true }>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN");
  const parsed = correctNetworkAdminEmailInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const { networkId, accountId, email } = parsed.data;
  return correctInvitedEmail({
    deps: { ...deps, accountByEmail: deps.store.accountByEmail },
    accountId,
    email,
    sharedMessage: "Esta conta também tem acesso em outra rede, escola ou loja. Fale com o suporte técnico para corrigir o e-mail.",
    current: () => deps.store.invitedAdmin(networkId, accountId),
    replace: () => deps.store.replaceAdminEmail(networkId, accountId, email, actor),
  });
}
