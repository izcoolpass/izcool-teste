import type { Severity } from "./filters";

/** pt-BR names of the event kinds the app records; anything else shows its raw kind. */
export const EVENT_KIND_LABEL: Readonly<Record<string, string>> = {
  "app.error": "Erro do servidor",
  "account.suspended": "Conta suspensa",
  "account.mfa_codes_regenerated": "Códigos de recuperação renovados",
  "account.mfa_enabled": "Verificação em duas etapas ativada",
  "account.mfa_recovered": "Acesso recuperado com código de recuperação",
  "account.mfa_recovery_code_used": "Código de recuperação usado",
  "account.mfa_reset": "Verificação em duas etapas redefinida",
  "auth.activation_blocked": "Ativação bloqueada",
  "auth.activation_claim_kept": "Ativação: vínculo mantido",
  "auth.activation_completed": "Ativação concluída",
  "auth.activation_failed": "Ativação com falha",
  "auth.activation_orphan_user": "Ativação: usuário sem conta",
  "auth.email_change_failed": "Troca de e-mail com falha",
  "auth.email_changed": "E-mail alterado",
  "auth.invite_accepted": "Convite aceito",
  "auth.mfa_failed": "Código da verificação em duas etapas errado",
  "auth.mfa_locked": "Verificação em duas etapas bloqueada",
  "auth.link_invalid": "Link inválido ou expirado",
  "auth.login_failed": "Login recusado",
  "auth.password_change_failed": "Troca de senha com falha",
  "auth.password_reset": "Senha redefinida",
  "auth.recovery_ignored": "Recuperação ignorada",
  "authz.area_denied": "Acesso negado a uma área",
  "counter.code_failed": "Código de atendente errado",
  "counter.code_lockout": "Link do balcão bloqueado por código",
  "counter.pin_failed": "PIN do balcão errado",
  "counter.pin_lockout": "Balcão bloqueado por PIN",
  "counter.scan_blocked": "Leitura bloqueada no balcão",
  "rate_limit.account_profile": "Limite: perfil da conta",
  "email.not_configured": "Envio de e-mails não configurado",
  "support.email_desync": "Suporte: e-mail fora de sincronia",
  "support.reauth_failed": "Suporte: senha do admin errada",
  "rate_limit.activation": "Limite: ativação",
  "rate_limit.confirm": "Limite: confirmação",
  "rate_limit.counter_write": "Limite: balcão",
  "rate_limit.dependent_request": "Limite: pedido de dependente",
  "rate_limit.dependent_write": "Limite: decisão sobre dependente",
  "rate_limit.email_change": "Limite: troca de e-mail",
  "rate_limit.erasure": "Limite: apagamento",
  "rate_limit.guardian_claim": "Limite: pedido de responsável",
  "guardian_claim.daily_limit": "Pedido de responsável: limite do dia atingido",
  "rate_limit.history_export": "Limite: exportação do histórico",
  "rate_limit.login": "Limite: login",
  "rate_limit.network_report": "Limite: relatório da rede",
  "rate_limit.photo_view": "Limite: ver fotos",
  "rate_limit.recovery": "Limite: recuperação de senha",
  "rate_limit.site_contact": "Limite: contato do site",
  "rate_limit.recovery_global": "Limite global: recuperação de senha",
  "rate_limit.school_settings": "Limite: ajustes da instituição",
};

/** Options of the "Tipo" filter: one exact kind and whole families (prefix). */
export const KIND_FILTER_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "app.error", label: "Erros do servidor" },
  { value: "auth", label: "Login e ativação" },
  { value: "authz", label: "Acesso negado" },
  { value: "counter", label: "Balcão" },
  { value: "rate_limit", label: "Limites de uso" },
  { value: "account", label: "Contas" },
  { value: "support", label: "Suporte" },
];

export function kindLabel(kind: string): string {
  return EVENT_KIND_LABEL[kind] ?? kind;
}

export const SEVERITY_LABEL: Readonly<Record<Severity, { label: string; tone: "info" | "warning" | "danger" }>> = {
  info: { label: "Informação", tone: "info" },
  warning: { label: "Atenção", tone: "warning" },
  critical: { label: "Crítico", tone: "danger" },
};

/** pt-BR names of the audit actions; `support.*` falls back to a readable prefix, the rest to the raw action. */
export const AUDIT_ACTION_LABEL: Readonly<Record<string, string>> = {
  "account.activate": "Conta ativada",
  "account.email_change": "E-mail de login alterado",
  "account.erase": "Conta apagada",
  "account.mfa_codes_regenerated": "Códigos de recuperação renovados",
  "account.mfa_enabled": "Verificação em duas etapas ativada",
  "account.mfa_recovered": "Acesso recuperado com código de recuperação",
  "account.mfa_recovery_code_used": "Código de recuperação usado",
  "account.mfa_reset": "Verificação em duas etapas redefinida",
  "account.password_change": "Senha alterada",
  "account.password_reset": "Senha redefinida",
  "account.profile": "Perfil da conta atualizado",
  "account.suspend": "Conta suspensa",
  "activation_codes.issue": "Códigos de ativação emitidos",
  "consent.accepted": "Documentos aceitos",
  "legal_document.published": "Documento legal publicado",
  "legal_document.schedule_cancelled": "Agendamento de documento cancelado",
  "security_event.resolved": "Evento de segurança verificado",
  "plan.created": "Plano criado",
  "plan.updated": "Plano alterado",
  "platform_prices.updated": "Valores da plataforma alterados",
  "site.content_updated": "Textos do site alterados",
  "site.image_set": "Imagem do site enviada",
  "site.image_removed": "Imagem do site removida",
  "brand.icon_set": "Ícone enviado",
  "brand.icon_reset": "Ícone voltou ao padrão",
  "counter_link.created": "Link do balcão criado",
  "counter_link.rotated": "Link do balcão trocado",
  "counter_device.enrolled": "Aparelho liberado no balcão",
  "counter_device.staff_revoked": "Atendente desligado de um aparelho",
  "staff.access_code_set": "Código de atendente gerado",
  "member.update": "Cadastro alterado pela instituição",
  "support.member_update": "Suporte: cadastro de membro alterado",
  "support.school_update": "Suporte: dados da instituição alterados",
  "support.partner_update": "Suporte: dados do parceiro alterados",
  "member.activate": "Carteirinha ativada",
  "member.change_request": "Pedido de alteração de dados",
  "member.change_request_cpf_reveal": "CPF consultado em pedido de alteração",
  "member.cpf_reveal": "CPF consultado",
  "member.create": "Carteirinha criada",
  "member.erase": "Carteirinha apagada",
  "member.import": "Importação de carteirinhas",
  "member.photo_review": "Foto avaliada",
  "member.status": "Situação da carteirinha alterada",
  "partner.invite": "Loja convidada",
  "partner.status": "Situação da loja alterada",
  "redemption.cancel": "Desconto cancelado",
  "redemption.courtesy": "Cortesia registrada",
  "school.coordinator_email": "E-mail do coordenador corrigido",
  "school.create": "Instituição cadastrada",
  "school.invite_resend": "Convite reenviado",
  "school.status": "Situação da instituição alterada",
};

export function actionLabel(action: string): string {
  const known = AUDIT_ACTION_LABEL[action];
  if (known) return known;
  if (action.startsWith("support.")) return `Suporte: ${action.slice("support.".length).replaceAll("_", " ")}`;
  return action;
}
