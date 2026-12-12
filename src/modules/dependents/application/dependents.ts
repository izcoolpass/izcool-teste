import { planLink } from "@/modules/guardianship";
import { formatWait, RATE_LIMITS, type RateRule } from "@/modules/security";
import { clientTerms, type ClientTerms } from "@/shared/domain/client-terms";
import { DEMO_EMAIL_ONLY, isDemoEmail } from "@/shared/domain/demo";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { decideDependentInput, inviteDependentInput, platformRemoveDependentInput, reactivateDependentInput, removeDependentInput, requestDependentInput } from "../domain/dependent";
import type { ApproveOutcome, DependentDeps, DependentLogin, HolderActor, InviteOutcome, PlatformActor, ReactivateOutcome, ScopedHolder, ScopedStaff, StaffActor } from "./ports";

const GONE = "Este pedido não está mais aguardando.";
const OWN_FAMILY = "Você não decide pedidos que envolvem a sua própria família. Peça a outra pessoa da equipe.";
const day = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

const NOT_THE_HOLDER = "Só o titular da carteirinha pede dependentes.";
const STAFF_ONLY = (t: ClientTerms) => `Só a equipe da ${t.org} decide sobre dependentes.`;

function holderOf(actor: HolderActor): ScopedHolder | null {
  return actor.memberId && actor.schoolId ? { ...actor, memberId: actor.memberId, schoolId: actor.schoolId } : null;
}

function staffOf(actor: StaffActor): ScopedStaff | null {
  return actor.schoolId ? { ...actor, schoolId: actor.schoolId } : null;
}

/** One hit on an account rule and a school rule; the RATE_LIMITED result (and a security event) when either is spent. */
async function throttle(
  deps: Pick<DependentDeps, "limiter" | "events">,
  actor: { accountId: string; requestIp: string | null; schoolId: string },
  rules: { account: RateRule; school: RateRule },
  event: string,
  options: { failClosed?: boolean } = {},
): Promise<Result<never> | null> {
  const verdict = await deps.limiter.hit([{ rule: rules.account, key: actor.accountId }, { rule: rules.school, key: actor.schoolId }], options);
  if (verdict.allowed) return null;
  await deps.events.record({ kind: `rate_limit.${event}`, severity: "warning", statusCode: 429, actorAccountId: actor.accountId, schoolId: actor.schoolId, ip: actor.requestIp });
  return fail("RATE_LIMITED", { message: `Muitas tentativas seguidas. Aguarde ${formatWait(verdict.retryAfterSeconds)} e tente de novo.`, retryAfterSeconds: verdict.retryAfterSeconds });
}

const REQUEST_RULES = { account: RATE_LIMITS.dependentRequestAccount, school: RATE_LIMITS.dependentRequestSchool };
const WRITE_RULES = { account: RATE_LIMITS.dependentWriteAccount, school: RATE_LIMITS.dependentWriteSchool };
const PROBE_RULES = { account: RATE_LIMITS.cpfProbeAccount, school: RATE_LIMITS.cpfProbeSchool };

/**
 * D144 — the holder asks for a dependent. Only the holder's own student or employee card (never a
 * guardian profile, never a dependent). The school must have dependents on, a free slot must be left
 * (paid slots say "em breve") and the CPF must not be a titular or a live dependent (the 6-month lock is the slot's, D10).
 * An adult (18 or older on the school calendar day) needs an e-mail: that is their login.
 */
export async function requestDependent(deps: DependentDeps, actor: HolderActor, raw: Record<string, string>): Promise<Result<{ memberId: string; adult: boolean }>> {
  const holder = holderOf(actor);
  if (!holder) return fail("FORBIDDEN", { message: NOT_THE_HOLDER });
  const t = clientTerms(actor.clientKind);
  const limited = await throttle(deps, holder, REQUEST_RULES, "dependent_request");
  if (limited) return limited;

  const context = await deps.store.schoolContext(holder);
  if (!context) return fail("FORBIDDEN", { message: "A sua carteirinha precisa estar ativa para pedir dependentes." });
  if (!context.enabled) return fail("PRECONDITION_FAILED", { message: `Esta ${t.org} ainda não oferece dependentes.` });

  const parsed = requestDependentInput(context.today).safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const draft = parsed.data;
  if (deps.demo && draft.email && !isDemoEmail(draft.email)) return fail("VALIDATION_FAILED", { message: DEMO_EMAIL_ONLY, fields: { email: [DEMO_EMAIL_ONLY] } });

  const outcome = await deps.store.request(holder, draft, { digest: deps.cpf.digest(draft.cpf), sealed: deps.cpf.seal(draft.cpf) });
  switch (outcome.kind) {
    case "created":
      deps.outbox.deliverSoon();
      return ok({ memberId: outcome.memberId, adult: outcome.adult });
    case "not_enabled":
      return fail("PRECONDITION_FAILED", { message: `Esta ${t.org} ainda não oferece dependentes.` });
    case "holder_inactive":
      return fail("FORBIDDEN", { message: "A sua carteirinha precisa estar ativa para pedir dependentes." });
    case "email_required":
      return fail("VALIDATION_FAILED", { message: "Informe o e-mail de quem tem 18 anos ou mais.", fields: { email: ["Quem tem 18 anos ou mais precisa de um e-mail para entrar."] } });
    case "email_taken":
      return fail("CONFLICT", { message: "Este e-mail já é usado por outra carteirinha.", fields: { email: ["Este e-mail já é usado por outra carteirinha."] } });
    case "paid_only":
      return fail("PRECONDITION_FAILED", { message: "As vagas grátis acabaram. As vagas pagas chegam em breve." });
    case "full":
      return fail("PRECONDITION_FAILED", { message: "Você já usou todas as vagas de dependentes." });
    case "slot_locked":
      return fail("PRECONDITION_FAILED", {
        message: outcome.until ? `Todas as vagas grátis estão ocupadas ou travadas. A próxima libera em ${day(outcome.until)}.` : "Todas as vagas grátis estão ocupadas ou travadas.",
      });
    case "cpf_holder":
    case "cpf_dependent": {
      // "This CPF is taken" is an answer about a person: it spends the probe budget, which fails closed.
      const probe = await throttle(deps, holder, PROBE_RULES, "cpf_probe", { failClosed: true });
      if (probe) return probe;
      const message = outcome.kind === "cpf_holder"
        ? `Este CPF já tem carteirinha própria nesta ${t.org}. Confira o número digitado; se estiver certo, essa pessoa já tem carteirinha aqui e ${t.theAdmin} pode explicar.`
        : `Este CPF já é dependente nesta ${t.org}. Confira o número digitado; se estiver certo, essa pessoa já é dependente de alguém aqui e ${t.theAdmin} pode explicar.`;
      return fail("CONFLICT", { message, fields: { cpf: [message] } });
    }
  }
}

/**
 * D144 — coordination or RH decides a pending request of ITS school. Approving re-checks everything
 * under lock; an adult gets a login (invite by the outbox, or the existing account is linked and told,
 * as D134). Refusing needs a reason the holder reads. Nobody decides a request of their own family (D99).
 */
export async function decideDependent(deps: DependentDeps, actor: StaffActor, raw: Record<string, string>): Promise<Result<{ decision: "approve" | "reject" }>> {
  const staff = staffOf(actor);
  if (!staff) return fail("FORBIDDEN", { message: STAFF_ONLY(clientTerms(actor.clientKind)) });
  const parsed = decideDependentInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const input = parsed.data;
  const limited = await throttle(deps, staff, WRITE_RULES, "dependent_write");
  if (limited) return limited;

  if (input.decision === "reject") {
    const outcome = await deps.store.reject(staff, input.memberId, input.reason);
    if (outcome !== "ok") return refusal(outcome);
    deps.outbox.deliverSoon();
    return ok({ decision: "reject" });
  }

  const t = clientTerms(actor.clientKind);
  const contact = await deps.store.contact(staff, input.memberId);
  if (!contact) return fail("NOT_FOUND", { message: GONE });
  // The cheap refusals come first: a refusal must not leave an Auth user behind.
  if (contact.refusal) return approveRefusal(contact.refusal, t);
  let login: DependentLogin | null = null;
  if (contact.adult) {
    if (!contact.email) return fail("PRECONDITION_FAILED", { message: "Este pedido não tem e-mail. Recuse explicando o motivo." });
    const prepared = await prepareLogin(deps, staff, contact.email, contact.fullName);
    if (!prepared.ok) return prepared.result;
    login = prepared.login;
  }

  const outcome = await deps.store.approve(staff, input.memberId, login);
  if (outcome === "ok") {
    deps.outbox.deliverSoon();
    return ok({ decision: "approve" });
  }
  return approveRefusal(outcome, t);
}

/** The login of an adult dependent from an e-mail: the D134 plan, the Auth user for a new address. The staff's own account never qualifies (D99). */
async function prepareLogin(
  deps: DependentDeps, staff: ScopedStaff, email: string, fullName: string,
): Promise<{ ok: true; login: DependentLogin } | { ok: false; result: Result<never> }> {
  const plan = planLink(await deps.accounts.byEmail(email));
  if (plan.kind === "refuse") return { ok: false, result: fail("PRECONDITION_FAILED", { message: "A conta com este e-mail não pode receber acesso. Recuse o pedido explicando o motivo." }) };
  if (plan.kind === "activate" && plan.accountId === staff.accountId) return { ok: false, result: fail("FORBIDDEN", { message: OWN_FAMILY }) };
  const accountId = plan.kind === "invite_new" ? await deps.accounts.ensureUser(email, fullName) : plan.accountId;
  if (!accountId) return { ok: false, result: fail("UNAVAILABLE", { message: "Não foi possível preparar o acesso agora. Tente de novo em instantes." }) };
  return { ok: true, login: { plan, accountId } };
}

function approveRefusal(outcome: Exclude<ApproveOutcome, "ok">, t: ClientTerms): Result<never> {
  switch (outcome) {
    case "holder_inactive":
      return fail("PRECONDITION_FAILED", { message: "O titular não está com a carteirinha ativa. Recuse o pedido explicando o motivo." });
    case "not_enabled":
      return fail("PRECONDITION_FAILED", { message: `Dependentes estão desligados para esta ${t.org}. Recuse o pedido explicando o motivo.` });
    case "account_has_card":
      return fail("PRECONDITION_FAILED", { message: `Esta conta já tem outra carteirinha nesta ${t.org}. Recuse o pedido explicando o motivo.` });
    case "card_inactive":
      return fail("PRECONDITION_FAILED", { message: "A carteirinha do dependente não está ativa. Reative-a na ficha do dependente ou recuse o pedido." });
    case "email_taken":
      return fail("CONFLICT", { message: "O e-mail deste pedido já é usado por outra carteirinha. Recuse o pedido explicando o motivo." });
    case "login_required":
      return fail("CONFLICT", { message: "O dependente completou 18 anos agora e o pedido precisa de um e-mail. Abra o pedido de novo para aprovar." });
    default:
      return refusal(outcome);
  }
}

/** D144 — the staff bring back a dependent that was suspended with the holder (D18). Only the school decides; the holder must be active; D99 applies. */
export async function reactivateDependent(deps: DependentDeps, actor: StaffActor, raw: Record<string, string>): Promise<Result<{ reactivated: true }>> {
  const staff = staffOf(actor);
  if (!staff) return fail("FORBIDDEN", { message: STAFF_ONLY(clientTerms(actor.clientKind)) });
  const parsed = reactivateDependentInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const limited = await throttle(deps, staff, WRITE_RULES, "dependent_write");
  if (limited) return limited;
  const outcome: ReactivateOutcome = await deps.store.reactivate(staff, parsed.data.memberId);
  switch (outcome) {
    case "ok":
      return ok({ reactivated: true });
    case "own_household":
      return fail("FORBIDDEN", { message: OWN_FAMILY });
    case "holder_inactive":
      return fail("PRECONDITION_FAILED", { message: "O titular não está com a carteirinha ativa. Reative o titular primeiro." });
    case "not_suspended":
      return fail("PRECONDITION_FAILED", { message: "Este dependente não está suspenso." });
    case "not_found":
      return fail("NOT_FOUND", { message: "Este dependente não foi encontrado." });
  }
}

/** D144 — an approved dependent of 18 or older without a login: the staff types the e-mail and the adult invite goes out by the outbox (the link never shows on screen, D71). */
export async function inviteDependentAccess(deps: DependentDeps, actor: StaffActor, raw: Record<string, string>): Promise<Result<{ invited: true }>> {
  const staff = staffOf(actor);
  if (!staff) return fail("FORBIDDEN", { message: STAFF_ONLY(clientTerms(actor.clientKind)) });
  const parsed = inviteDependentInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const { memberId, email } = parsed.data;
  if (deps.demo && !isDemoEmail(email)) return fail("VALIDATION_FAILED", { message: DEMO_EMAIL_ONLY, fields: { email: [DEMO_EMAIL_ONLY] } });
  const limited = await throttle(deps, staff, WRITE_RULES, "dependent_write");
  if (limited) return limited;

  const t = clientTerms(actor.clientKind);
  const contact = await deps.store.inviteContact(staff, memberId);
  if (!contact) return fail("NOT_FOUND", { message: "Este dependente não foi encontrado." });
  if (contact.refusal) return inviteRefusal(contact.refusal, t);
  const prepared = await prepareLogin(deps, staff, email, contact.fullName);
  if (!prepared.ok) return prepared.result;

  const outcome = await deps.store.invite(staff, memberId, email, prepared.login);
  if (outcome !== "ok") return inviteRefusal(outcome, t);
  deps.outbox.deliverSoon();
  return ok({ invited: true });
}

function inviteRefusal(outcome: Exclude<InviteOutcome, "ok">, t: ClientTerms): Result<never> {
  switch (outcome) {
    case "own_household":
      return fail("FORBIDDEN", { message: OWN_FAMILY });
    case "holder_inactive":
      return fail("PRECONDITION_FAILED", { message: "O titular não está com a carteirinha ativa." });
    case "not_adult":
      return fail("PRECONDITION_FAILED", { message: "Só quem tem 18 anos ou mais recebe acesso próprio." });
    case "has_login":
      return fail("CONFLICT", { message: "Este dependente já tem acesso próprio." });
    case "account_has_card":
      return fail("PRECONDITION_FAILED", { message: `Esta conta já tem outra carteirinha nesta ${t.org}.` });
    case "email_taken":
      return fail("CONFLICT", { message: "Este e-mail já é usado por outra carteirinha.", fields: { email: ["Este e-mail já é usado por outra carteirinha."] } });
    case "not_found":
      return fail("NOT_FOUND", { message: "Este dependente não foi encontrado." });
  }
}

function refusal(outcome: "not_found" | "already_decided" | "own_household"): Result<never> {
  if (outcome === "own_household") return fail("FORBIDDEN", { message: OWN_FAMILY });
  return fail(outcome === "not_found" ? "NOT_FOUND" : "CONFLICT", { message: GONE });
}

/**
 * D144 — the holder removes their own dependent, or the staff of the school removes one of THEIR school
 * (never one of their own family, D99). A reason is required and stays in the audit. The slot stays
 * locked until the end of its 6 months (D10).
 */
async function remove(deps: DependentDeps, by: { holder: HolderActor } | { staff: StaffActor }, raw: Record<string, string>): Promise<Result<{ removed: true }>> {
  const holder = "holder" in by ? holderOf(by.holder) : null;
  const staff = "staff" in by ? staffOf(by.staff) : null;
  const who = holder ?? staff;
  if (!who) return fail("FORBIDDEN", { message: "holder" in by ? NOT_THE_HOLDER : STAFF_ONLY(clientTerms(by.staff.clientKind)) });
  const parsed = removeDependentInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const limited = await throttle(deps, who, WRITE_RULES, "dependent_write");
  if (limited) return limited;
  const outcome = await deps.store.remove(holder ? { by: "holder", holder } : { by: "staff", staff: staff! }, parsed.data.memberId, parsed.data.reason);
  if (outcome === "not_found") return fail("NOT_FOUND", { message: "Este dependente não está mais ativo." });
  if (outcome === "own_household") return fail("FORBIDDEN", { message: OWN_FAMILY });
  return ok({ removed: true });
}

export const removeOwnDependent = (deps: DependentDeps, actor: HolderActor, raw: Record<string, string>) => remove(deps, { holder: actor }, raw);
export const removeDependentAsStaff = (deps: DependentDeps, actor: StaffActor, raw: Record<string, string>) => remove(deps, { staff: actor }, raw);

/** D160 — the super admin removes a dependent of any institution as support (reason of 10 or more characters, D99 applies). The holder and the dependent's login are told. */
export async function removeDependentAsPlatform(deps: DependentDeps, actor: PlatformActor, raw: Record<string, string>): Promise<Result<{ removed: true }>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN");
  const parsed = platformRemoveDependentInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const { schoolId, memberId, reason } = parsed.data;
  const verdict = await deps.limiter.hit([{ rule: RATE_LIMITS.supportActionAdmin, key: actor.accountId }]);
  if (!verdict.allowed) {
    return fail("RATE_LIMITED", { message: `Muitas operações seguidas. Aguarde ${formatWait(verdict.retryAfterSeconds)} e tente de novo.`, retryAfterSeconds: verdict.retryAfterSeconds });
  }
  const outcome = await deps.store.remove({ by: "platform", staff: { accountId: actor.accountId, requestIp: actor.requestIp, schoolId } }, memberId, reason);
  if (outcome === "not_found") return fail("NOT_FOUND", { message: "Este dependente não está mais ativo." });
  if (outcome === "own_household") return fail("FORBIDDEN", { message: OWN_FAMILY });
  return ok({ removed: true });
}
