/** What the history screens list: a use that stood, one that was cancelled, or (store only, D156) an offline use the server refused at sync. Denied attempts are never listed. */
export type UseStatus = "approved" | "cancelled" | "offline_invalidated";
export type UseMemberKind = "student" | "employee" | "dependent";

export const USE_STATUS_LABEL: Record<UseStatus, string> = { approved: "Registrado", cancelled: "Cancelado", offline_invalidated: "Recusado offline" };
export const MEMBER_KIND_LABEL: Record<UseMemberKind, string> = { student: "Aluno", employee: "Funcionário", dependent: "Dependente" };

/** Shown when the person behind a use was erased (D58): the history stays, the member code does not. */
export const ERASED_MEMBER_LABEL = "Cadastro apagado";
/** Shown to a member when the store or the benefício can no longer be read (ended, paused or removed). */
export const UNAVAILABLE_STORE_LABEL = "Loja parceira";
export const UNAVAILABLE_BENEFIT_LABEL = "Benefício que não está mais disponível";

/** One use as the member sees it. */
export interface MemberUse {
  id: string;
  at: Date;
  timeZone: string;
  storeName: string | null;
  benefitTitle: string | null;
  savedCents: number;
  status: UseStatus;
  courtesy: boolean;
}

export interface MemberHistory {
  /** All approved uses of the card, cancelled ones excluded. */
  totalSavedCents: number;
  usesCount: number;
  /** Rows that can be listed (approved plus cancelled). */
  listed: number;
  rows: readonly MemberUse[];
}

/** One use as the store sees it. No CPF, no name, no photo: the member code is the identifier. */
export interface StoreUse {
  id: string;
  at: Date;
  timeZone: string;
  schoolName: string;
  memberCode: string | null;
  memberKind: UseMemberKind | null;
  benefitTitle: string | null;
  attendant: string;
  purchaseCents: number | null;
  discountCents: number;
  savedCents: number;
  status: UseStatus;
  courtesy: boolean;
  cancelReason: string | null;
  /** D147: approved and under 24 h old, so the owner may still cancel it. */
  cancellable: boolean;
  /** D156: registered offline and decided at sync. */
  offline?: boolean;
  /** D156: why an `offline_invalidated` use was refused (a counter deny reason). */
  denyReason?: string | null;
}

export interface StoreHistory {
  /** Approved uses and what they saved in the whole period, whatever the status filter says. */
  usesCount: number;
  totalSavedCents: number;
  /** Rows matching every filter (what pagination counts). */
  listed: number;
  rows: readonly StoreUse[];
}

export interface StoreFilters {
  from: string;
  to: string;
  timeZone: string;
  status: UseStatus | undefined;
}
