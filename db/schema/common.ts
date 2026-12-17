import { customType, pgSchema, timestamp } from "drizzle-orm/pg-core";

/**
 * Typed mirror of supabase/migrations (the SQL is the source of truth — D75). Tables live in the
 * non-exposed `app` schema (D63). tests/integration/core/db-privileges.test.ts fails if this file and the
 * database disagree on tables, columns or nullability.
 */
export const app = pgSchema("app");

export const citext = customType<{ data: string }>({
  dataType: () => "extensions.citext",
});

export const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
export const updatedAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

// Enums (mirror 0001_foundation.sql)
export const networkStatus = app.enum("network_status", ["active", "suspended", "cancelled"]);
export const schoolStatus = app.enum("school_status", ["trial", "active", "suspended", "cancelled"]);
export const clientKind = app.enum("client_kind", ["school", "company"]);
export const accountStatus = app.enum("account_status", ["invited", "active", "suspended"]);
export const appRole = app.enum("app_role", ["super_admin", "network_admin", "school_admin", "school_staff", "partner_owner"]);
export const assignmentStatus = app.enum("assignment_status", ["active", "revoked"]);
export const memberKind = app.enum("member_kind", ["student", "employee", "dependent"]);
export const memberStatus = app.enum("member_status", ["active", "suspended", "cancelled", "graduated", "dismissed"]);
export const photoStatus = app.enum("photo_status", ["draft", "pending", "approved", "rejected"]);
export const reviewStatus = app.enum("review_status", ["pending", "approved", "rejected"]);
export const recordSource = app.enum("record_source", ["manual", "import", "api"]);
export const changeField = app.enum("change_field", ["full_name", "cpf", "birth_date"]);
export const importKind = app.enum("import_kind", ["student", "employee"]);
export const importMode = app.enum("import_mode", ["upsert", "full_sync"]);
export const importStatus = app.enum("import_status", ["dry_run", "applied", "failed"]);
export const erasureReason = app.enum("erasure_reason", ["retention", "data_subject_request", "account_deletion"]);
export const slotType = app.enum("slot_type", ["free", "paid"]);
export const dependentStatus = app.enum("dependent_status", ["pending", "approved", "rejected", "removed"]);
export const partnerStatus = app.enum("partner_status", ["pending", "active", "paused", "blocked"]);
export const staffStatus = app.enum("staff_status", ["active", "suspended"]);
export const partnershipStatus = app.enum("partnership_status", ["pending", "active", "paused", "ended"]);
export const benefitStatus = app.enum("benefit_status", ["draft", "active", "paused", "archived"]);
export const offerType = app.enum("offer_type", ["permanente", "relampago", "evento", "estoque_limitado", "aniversario", "primeira_visita", "reconquista", "horario_morto", "progressiva"]);
export const discountType = app.enum("discount_type", ["percent", "fixed", "gift", "combo"]);
export const benefitAudience = app.enum("benefit_audience", ["todos", "alunos", "funcionarios"]);
export const limitRule = app.enum("limit_rule", ["unlimited", "per_day", "per_week", "per_month", "per_semester", "per_year", "once_ever", "cooldown", "total_pool"]);
export const limitScope = app.enum("limit_scope", ["member", "family"]);
export const valueCaptureMode = app.enum("value_capture_mode", ["estimated", "real"]);
export const promoApprovalMode = app.enum("promo_approval_mode", ["auto", "manual"]);
export const billingCycle = app.enum("billing_cycle", ["monthly", "semester", "yearly"]);
export const redemptionMethod = app.enum("redemption_method", ["cpf", "member_code"]);
export const redemptionStatus = app.enum("redemption_status", ["approved", "denied", "cancelled", "offline_invalidated"]);
export const denyReason = app.enum("deny_reason", [
  "nao_encontrado", "foto_pendente", "dependente_nao_aprovado", "aluno_suspenso", "vinculo_encerrado", "matricula_cancelada",
  "carteirinha_vencida", "escola_inativa", "parceria_encerrada", "promocao_encerrada", "fora_do_horario", "esgotado", "limite_atingido", "rate_limit", "offline_expired",
]);
export const valueMode = app.enum("value_mode", ["estimated", "real"]);
export const consentDoc = app.enum("consent_doc", ["termos_uso", "privacidade", "termo_aluno", "termo_responsavel", "ciencia_dependente_pago", "contrato_escola", "termo_parceiro"]);
export const notificationKind = app.enum("notification_kind", [
  "photo_approved", "photo_rejected", "dependent_approved", "dependent_rejected", "change_request_decided", "courtesy_granted", "access_link_sent", "school_notice", "promotion", "card_status_changed", "offer_published", "nps_request", "monthly_report", "platform_notice", "system_notice", "offline_invalidated",
  "partnership_changed", "dependent_removed", "dependent_slot_decided", "dependent_slot_requested",
  "photo_needed", "counter_photo_refused",
  "network_unit_status", "network_capacity", "network_monthly_summary",
]);
export const outboxStatus = app.enum("outbox_status", ["pending", "sent", "failed", "dead"]);
export const securitySeverity = app.enum("security_severity", ["info", "warning", "critical"]);
export const subscriptionKind = app.enum("subscription_kind", ["school_plan", "dependent_pack"]);
export const subscriptionStatus = app.enum("subscription_status", ["trialing", "active", "past_due", "canceled"]);
export const paymentStatus = app.enum("payment_status", ["pending", "confirmed", "overdue", "refunded", "canceled"]);
export const relationship = app.enum("relationship", [
  "conjuge", "companheiro", "filho", "enteado", "pai", "mae", "irmao", "avo", "neto", "bisavo", "tio", "sobrinho", "primo", "padrasto", "meio_irmao",
  "sogro", "genro_nora", "cunhado", "padrinho", "afilhado", "filho_adotivo", "tutelado", "curatelado", "amigo", "colega_republica", "outro",
]);
