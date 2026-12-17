import { z } from "zod";
import { clientTerms } from "@/shared/domain/client-terms";

/** Outcome of one delivery attempt, as the outbox worker settles it. `code` tags a failure the operator should see as an event. */
export type NoticeOutcome = { kind: "sent" } | { kind: "retry"; error: string } | { kind: "failed"; error: string; code?: "not_configured" };

export const NOTICE_KINDS = ["alert", "support_email_changed", "support_account_suspended", "support_account_reactivated", "support_signed_out", "mfa_changed", "site_contact", "guardian_linked", "guardian_request_approved", "guardian_request_rejected", "dependent_requested", "dependent_approved", "dependent_rejected", "dependent_linked", "account_deletion_code", "monthly_report", "account_closure_request", "account_closure_cancelled", "account_closure_concluded", "role_invitation"] as const;

/** `email.notice` rows in `app.outbox`: who gets it (one address or a short list), what it is, and the values the template needs. */
export const noticePayload = z.object({
  kind: z.enum(NOTICE_KINDS),
  to: z.union([z.email(), z.array(z.email()).min(1).max(10)]),
  /** D124: where a reply goes (the contact form sends the visitor's address here). */
  replyTo: z.email().optional(),
  data: z.record(z.string(), z.string()),
});
export type NoticePayload = z.infer<typeof noticePayload>;

export interface NoticeMail {
  subject: string;
  html: string;
  text: string;
}

/** D119: links to admin pages (the only links these mails carry) use the admin address when there is one. */
export function adminSiteUrl(env: { ADMIN_SITE_URL?: string | undefined; NEXT_PUBLIC_SITE_URL: string }): string {
  return env.ADMIN_SITE_URL ?? env.NEXT_PUBLIC_SITE_URL;
}

export const SUPPORT_CONTACT = "contato@izcool.com.br";

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
}

/** A header-safe single line: no breaks, so a value can never inject a header or a second line. */
const oneLine = (value: string | undefined, max = 200) => (value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Brand kit v1.3: the colour logo, hosted from /brand/ (an e-mail needs an absolute URL). 300 px wide shows it sharp on retina. */
const LOGO_PATH = "/brand/email-logo-600.png";

/** With `sections`, a paragraph that starts with "## " is a section title and the lines under it sit closer together. */
function page(siteUrl: string, title: string, paragraphs: readonly string[], link?: { url: string; label: string }, sections = false): { html: string; text: string } {
  // Same layout as supabase/templates/*.html (brand v1.3): logo, white card, blue button, support footer.
  const logo = `<tr><td style="padding:0 8px 16px"><img src="${escapeHtml(`${siteUrl.replace(/\/+$/, "")}${LOGO_PATH}`)}" alt="Izcool pass" width="150" style="display:block;border:0;height:auto;width:150px" /></td></tr>`;
  const isHeading = (p: string) => sections && p.startsWith("## ");
  const body = paragraphs
    .map((p) =>
      isHeading(p)
        ? `<h2 style="margin:24px 0 8px;padding:16px 0 0;border-top:1px solid #e6eaf8;font-size:17px;line-height:24px;font-weight:700">${escapeHtml(p.slice(3))}</h2>`
        : `<p style="margin:0 0 ${sections ? 8 : 16}px;font-size:16px;line-height:24px">${escapeHtml(p)}</p>`,
    )
    .join("");
  const button = link
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 0"><tr><td style="border-radius:10px;background:#1a4bff"><a href="${escapeHtml(link.url)}" style="display:inline-block;padding:14px 28px;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px">${escapeHtml(link.label)}</a></td></tr></table>`
    : "";
  const card = `<tr><td style="background:#ffffff;border:1px solid #e6eaf8;border-radius:16px;padding:32px 28px"><h1 style="margin:0 0 12px;font-size:22px;line-height:28px;font-weight:800">${escapeHtml(title)}</h1>${body}${button}</td></tr>`;
  const footer = `<tr><td style="padding:16px 8px 0;font-size:12px;line-height:18px;color:#545678">Izcool pass · carteirinha digital e rede de benefícios. Dúvidas: ${SUPPORT_CONTACT}</td></tr>`;
  return {
    html: `<div style="margin:0;padding:24px 12px;background:#f6f8ff;font-family:Inter,'Segoe UI',Arial,sans-serif;color:#0d0b26"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto">${logo}${card}${footer}</table></div>`,
    text: [title, ...paragraphs.map((p) => (isHeading(p) ? `--- ${p.slice(3)} ---` : p)), ...(link ? [`${link.label}: ${link.url}`] : [])].join("\n\n"),
  };
}

function alertMail(data: Record<string, string>, siteUrl: string): NoticeMail {
  const kind = oneLine(data.kind, 80);
  const where = oneLine(data.path, 120);
  const digest = oneLine(data.digest, 64);
  // The readable name is resolved by the producer (the security module); the raw kind is the fallback.
  const label = oneLine(data.label, 80) || kind;
  const filter = digest ? `code=${encodeURIComponent(digest)}` : `kind=${encodeURIComponent(kind)}`;
  const lines = [
    `Tipo: ${label}`,
    `Gravidade: ${oneLine(data.severity, 20) || "—"}`,
    `Página: ${where || "—"}`,
    `Mensagem: ${oneLine(data.message, 300) || "—"}`,
    ...(digest ? [`Código: ${digest}`] : []),
  ];
  const { html, text } = page(siteUrl, "Aviso de segurança do Izcool pass", lines, { url: `${siteUrl}/admin/seguranca?${filter}`, label: "Abrir no painel" });
  return { subject: `[Izcool pass] ${label}${where ? `: ${where}` : ""}`, html, text };
}

const NOT_YOU = `Se não reconhece essa ação, fale com ${SUPPORT_CONTACT}.`;

function supportEmailChangedMail(data: Record<string, string>, siteUrl: string): NoticeMail {
  const masked = oneLine(data.newEmailMasked, 120);
  const lines = [`O e-mail de login da sua conta no Izcool pass foi alterado pelo suporte para ${masked}.`, `Se você não pediu essa alteração, fale com ${SUPPORT_CONTACT}.`];
  const { html, text } = page(siteUrl, "Seu e-mail do Izcool pass foi alterado", lines);
  return { subject: "Seu e-mail do Izcool pass foi alterado pelo suporte", html, text };
}

/** The account notices that carry no data: a fixed title, one sentence of what happened, and who to call. */
const ACCOUNT_NOTICES = {
  support_account_suspended: { title: "Sua conta do Izcool pass foi suspensa", what: "O suporte do Izcool pass suspendeu a sua conta. Você não consegue entrar enquanto ela estiver suspensa." },
  support_account_reactivated: { title: "Sua conta do Izcool pass foi reativada", what: "O suporte do Izcool pass reativou a sua conta. Você já pode entrar de novo com a sua senha." },
  support_signed_out: { title: "Você foi desconectado do Izcool pass", what: "O suporte do Izcool pass encerrou as suas sessões. Você precisa entrar de novo em cada aparelho." },
  account_closure_concluded: { title: "O encerramento da sua conta foi concluído", what: "A equipe do Izcool pass concluiu o seu pedido. Os seus acessos de equipe foram removidos e as suas sessões terminaram. Se você tem carteirinha, ela continua como estava. O seu login não foi apagado: para apagar os seus dados, fale com a nossa equipe." },
} as const;

function accountNotice(kind: keyof typeof ACCOUNT_NOTICES, siteUrl: string): NoticeMail {
  const { title, what } = ACCOUNT_NOTICES[kind];
  const { html, text } = page(siteUrl, title, [what, NOT_YOU]);
  return { subject: title, html, text };
}

/** D120: what happened to the two-step verification, as the producer names it (`data.what`). */
const MFA_WHAT: Readonly<Record<string, string>> = {
  enabled: "ativada",
  recovered: "redefinida por código de recuperação",
  reset: "redefinida pelo suporte",
};

function mfaChangedMail(data: Record<string, string>, siteUrl: string): NoticeMail | null {
  const what = MFA_WHAT[data.what ?? ""];
  if (!what) return null;
  const title = "A verificação em duas etapas da sua conta mudou";
  const { html, text } = page(siteUrl, title, [`A verificação em duas etapas da sua conta foi ${what}.`, `Se não foi você, fale com ${SUPPORT_CONTACT}.`]);
  return { subject: title, html, text };
}

/**
 * D134/D135: a live account was linked as responsável of one or more students; children are named by
 * first name only. `childCount` above 1 (the school's import links siblings together) makes it ONE
 * notice that lists them all, instead of one per child.
 */
function guardianLinkedMail(data: Record<string, string>, siteUrl: string): NoticeMail | null {
  const many = Number(data.childCount) > 1;
  const child = oneLine(data.childFirstName, many ? 160 : 60);
  if (!child) return null;
  const school = oneLine(data.schoolName, 120);
  const title = many ? `Você agora pode abrir as carteirinhas de ${child} no Izcool pass` : `Você agora pode abrir a carteirinha de ${child} no Izcool pass`;
  const lines = [
    `${school ? `A escola ${school} vinculou` : "A escola vinculou"} a sua conta como responsável por ${child}.`,
    `Entre com o seu e-mail e a sua senha e escolha ${many ? "a carteirinha de cada um" : "a carteirinha"} no menu Trocar perfil.`,
    `Se você não reconhece este vínculo, fale com a escola ou com ${SUPPORT_CONTACT}.`,
  ];
  const { html, text } = page(siteUrl, title, lines, { url: `${siteUrl.replace(/\/+$/, "")}/login`, label: "Entrar no Izcool pass" });
  return { subject: title, html, text };
}

/** D136: the school approved the request of a signed-in account to open a student's card; the child is named by first name only. */
function guardianRequestApprovedMail(data: Record<string, string>, siteUrl: string): NoticeMail | null {
  const child = oneLine(data.childFirstName, 60);
  if (!child) return null;
  const school = oneLine(data.schoolName, 120);
  const title = `Seu pedido para abrir a carteirinha de ${child} foi aprovado`;
  const lines = [
    `${school ? `A escola ${school} aprovou` : "A escola aprovou"} o seu pedido para ser responsável por ${child}.`,
    "Entre com o seu e-mail e a sua senha e escolha a carteirinha no menu Trocar perfil.",
    `Se você não fez este pedido, fale com a escola ou com ${SUPPORT_CONTACT}.`,
  ];
  const { html, text } = page(siteUrl, title, lines, { url: `${siteUrl.replace(/\/+$/, "")}/login`, label: "Entrar no Izcool pass" });
  return { subject: title, html, text };
}

/** D136: the school refused it; the reason the staff wrote is shown as one line, escaped like every value. */
function guardianRequestRejectedMail(data: Record<string, string>, siteUrl: string): NoticeMail | null {
  const child = oneLine(data.childFirstName, 60);
  if (!child) return null;
  const school = oneLine(data.schoolName, 120);
  const reason = oneLine(data.reason, 300);
  const title = `Seu pedido para abrir a carteirinha de ${child} foi recusado`;
  const lines = [
    `${school ? `A escola ${school} recusou` : "A escola recusou"} o seu pedido para ser responsável por ${child}.`,
    ...(reason ? [`Motivo: ${reason}`] : []),
    `Se precisar, fale com a escola ou com ${SUPPORT_CONTACT}.`,
  ];
  const { html, text } = page(siteUrl, title, lines);
  return { subject: title, html, text };
}

/** D144: the words follow the kind of the client (escola or empresa); the dependent is named by first name only. */
function dependentMail(kind: "dependent_requested" | "dependent_approved" | "dependent_rejected" | "dependent_linked", data: Record<string, string>, siteUrl: string): NoticeMail | null {
  const t = clientTerms(data.clientKind === "company" ? "company" : "school");
  const name = oneLine(data.dependentFirstName, 60);
  const school = oneLine(data.schoolName, 120);
  const reason = oneLine(data.reason, 300);
  const login = { url: `${siteUrl.replace(/\/+$/, "")}/login`, label: "Entrar no Izcool pass" };
  if (kind !== "dependent_requested" && kind !== "dependent_linked" && !name) return null;
  const copy = {
    dependent_requested: {
      title: "Novo pedido de dependente aguardando análise",
      lines: [`${school ? `Há um novo pedido de dependente na ${t.org} ${school}` : `Há um novo pedido de dependente na ${t.org}`}, aguardando a decisão ${t.ofAdmin}.`, "Entre no Izcool pass para analisar."],
    },
    dependent_approved: {
      title: `O pedido de dependente de ${name} foi aprovado`,
      lines: [`${school ? `A ${t.org} ${school} aprovou` : `A ${t.org} aprovou`} o pedido de ${name} como seu dependente.`, "Quem tem 18 anos ou mais recebe um e-mail para criar o próprio acesso. Quem é menor aparece na sua carteirinha."],
    },
    dependent_rejected: {
      title: `O pedido de dependente de ${name} foi recusado`,
      lines: [`${school ? `A ${t.org} ${school} recusou` : `A ${t.org} recusou`} o pedido de ${name} como seu dependente.`, ...(reason ? [`Motivo: ${reason}`] : []), `Se precisar, fale com ${t.theAdmin} ou com ${SUPPORT_CONTACT}.`],
    },
    dependent_linked: {
      title: "Você agora tem uma carteirinha de dependente no Izcool pass",
      lines: [`${school ? `A ${t.org} ${school} aprovou` : `A ${t.org} aprovou`} a sua carteirinha de dependente e ligou à sua conta.`, "Entre com o seu e-mail e a sua senha e escolha a carteirinha no menu Trocar perfil.", `Se você não reconhece este vínculo, fale com ${t.theAdmin} ou com ${SUPPORT_CONTACT}.`],
    },
  }[kind];
  // The staff goes straight to the queue (the sign-in sends them back after the login).
  const queue = { url: `${siteUrl.replace(/\/+$/, "")}/instituicao/dependentes`, label: "Analisar o pedido" };
  const { html, text } = page(siteUrl, copy.title, copy.lines, kind === "dependent_rejected" ? undefined : kind === "dependent_requested" ? queue : login);
  return { subject: copy.title, html, text };
}

/** D124: a message from the site's contact form, to the team. Every value is the visitor's, so each goes through `oneLine`/escape. */
function siteContactMail(data: Record<string, string>, siteUrl: string): NoticeMail | null {
  const school = oneLine(data.school, 120);
  const email = oneLine(data.email, 160);
  if (!school || !email) return null;
  const message = (data.message ?? "").trim().slice(0, 1000).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const lines = [
    `Nome: ${oneLine(data.name, 100)}`,
    `Escola: ${school}`,
    `Cidade: ${oneLine(data.city, 80)}`,
    `E-mail: ${email}`,
    `WhatsApp: ${oneLine(data.whatsapp, 20)}`,
    ...(message.length > 0 ? ["Mensagem:", ...message] : ["Sem mensagem."]),
    "A pessoa concordou em receber contato por e-mail e WhatsApp. Responder a este e-mail leva a resposta para ela.",
  ];
  const { html, text } = page(siteUrl, "Novo contato pelo site do Izcool pass", lines);
  return { subject: `[Izcool pass] Contato pelo site: ${school}`, html, text };
}

/** D148: the code that confirms deleting one's own account. Sent directly (never queued): the code must not rest in the outbox. */
function accountDeletionCodeMail(data: Record<string, string>, siteUrl: string): NoticeMail | null {
  const code = oneLine(data.code, 6);
  if (!/^\d{6}$/.test(code)) return null;
  const title = `Seu código para excluir a conta: ${code}`;
  const lines = [
    `Digite ${code} na tela Minha conta para confirmar a exclusão. O código vale por 15 minutos.`,
    "Depois de confirmar, todos os seus dados são excluídos: carteirinhas, fotos, dependentes e o login. Não dá para recuperar.",
    `Se não foi você que pediu, ignore este e-mail e troque a sua senha. Dúvidas: ${SUPPORT_CONTACT}.`,
  ];
  const { html, text } = page(siteUrl, title, lines);
  return { subject: title, html, text };
}

/** D161: a staff account asks the team to close it. The producer writes the lines; each is one escaped line here. */
function accountClosureRequestMail(data: Record<string, string>, siteUrl: string): NoticeMail | null {
  const subject = oneLine(data.subject, 200);
  const lines = (data.body ?? "").split("\n").map((l) => oneLine(l, 1000)).filter(Boolean).slice(0, 80);
  if (!subject || lines.length === 0) return null;
  const { html, text } = page(siteUrl, "Pedido de encerramento de conta", lines, { url: `${siteUrl.replace(/\/+$/, "")}/admin/encerramentos`, label: "Abrir no painel" }, true);
  return { subject, html, text };
}

/** D163: the team cancelled the request; the account stays as it was and the person reads why. */
function accountClosureCancelledMail(data: Record<string, string>, siteUrl: string): NoticeMail | null {
  const reason = oneLine(data.reason, 500);
  if (!reason) return null;
  const title = "Seu pedido de encerramento foi cancelado";
  const { html, text } = page(siteUrl, title, ["A equipe do Izcool pass cancelou o seu pedido de encerramento. A sua conta continua como estava.", `Motivo: ${reason}`, `Se ainda quiser encerrar a conta, envie outro pedido em Minha conta, a partir de 24 horas depois do primeiro, ou fale com ${SUPPORT_CONTACT}.`]);
  return { subject: title, html, text };
}

/** D153: the month's report is ready. A link to the statistics page of the area, no attachment, no names and no numbers. */
function monthlyReportMail(data: Record<string, string>, siteUrl: string): NoticeMail | null {
  const month = oneLine(data.month, 40);
  const path = data.area === "escola" ? "/instituicao/estatisticas" : data.area === "parceiro" ? "/parceiro/estatisticas" : null;
  if (!month || !path) return null;
  const title = `O relatório de ${month} do Izcool pass está pronto`;
  const lines = [`O relatório mensal com os números de ${month} já pode ser baixado em PDF.`, "Entre no Izcool pass, abra Estatísticas e escolha Baixar relatório do mês."];
  const { html, text } = page(siteUrl, title, lines, { url: `${siteUrl.replace(/\/+$/, "")}${path}`, label: "Abrir as estatísticas" });
  return { subject: title, html, text };
}

/** D175: an existing account is invited to a role. No token: signing in as the account at /convites is the proof; nothing changes until it accepts. */
function roleInvitationMail(data: Record<string, string>, siteUrl: string): NoticeMail | null {
  const scope = oneLine(data.scopeName, 120);
  const access = oneLine(data.access, 200);
  const deadline = oneLine(data.deadline, 10);
  if (!scope || !access || !/^\d{2}\/\d{2}\/\d{4}$/.test(deadline)) return null;
  const title = `Convite para administrar ${scope}`;
  const lines = [
    `Você recebeu um convite para administrar ${scope} no Izcool pass.`,
    `Acesso: ${access}.`,
    "Nada muda na sua conta enquanto você não aceitar. Para decidir, entre no Izcool pass com este e-mail e aceite ou recuse o convite.",
    `O último dia para aceitar é ${deadline}.`,
    "Se você não esperava este convite, ignore este e-mail: nada será alterado.",
  ];
  const { html, text } = page(siteUrl, title, lines, { url: `${siteUrl.replace(/\/+$/, "")}/convites`, label: "Ver o convite" });
  return { subject: title, html, text };
}

/** pt-BR subject and body for a notice. Every interpolated value is HTML-escaped; null when a required value is missing. */
export function buildNotice(payload: NoticePayload, siteUrl: string): NoticeMail | null {
  switch (payload.kind) {
    case "alert":
      return alertMail(payload.data, siteUrl.replace(/\/+$/, ""));
    case "support_email_changed":
      return payload.data.newEmailMasked ? supportEmailChangedMail(payload.data, siteUrl) : null;
    case "mfa_changed":
      return mfaChangedMail(payload.data, siteUrl);
    case "site_contact":
      return siteContactMail(payload.data, siteUrl);
    case "guardian_linked":
      return guardianLinkedMail(payload.data, siteUrl);
    case "guardian_request_approved":
      return guardianRequestApprovedMail(payload.data, siteUrl);
    case "guardian_request_rejected":
      return guardianRequestRejectedMail(payload.data, siteUrl);
    case "dependent_requested":
    case "dependent_approved":
    case "dependent_rejected":
    case "dependent_linked":
      return dependentMail(payload.kind, payload.data, siteUrl);
    case "account_deletion_code":
      return accountDeletionCodeMail(payload.data, siteUrl);
    case "monthly_report":
      return monthlyReportMail(payload.data, siteUrl);
    case "account_closure_request":
      return accountClosureRequestMail(payload.data, siteUrl);
    case "account_closure_cancelled":
      return accountClosureCancelledMail(payload.data, siteUrl);
    case "role_invitation":
      return roleInvitationMail(payload.data, siteUrl);
    default:
      return accountNotice(payload.kind, siteUrl);
  }
}

/** 2xx sent; 429 and 5xx try again later; any other status will not improve by retrying. */
export function outcomeFromStatus(status: number): NoticeOutcome {
  if (status >= 200 && status < 300) return { kind: "sent" };
  if (status === 429) return { kind: "retry", error: "Limite de envio de e-mails atingido. Uma nova tentativa acontece automaticamente." };
  if (status >= 500) return { kind: "retry", error: "O serviço de e-mail está instável. Uma nova tentativa acontece automaticamente." };
  return { kind: "failed", error: `O serviço de e-mail recusou o envio (HTTP ${status}). Confira a chave e o remetente.` };
}
