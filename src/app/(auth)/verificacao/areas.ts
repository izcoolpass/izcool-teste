import type { Area } from "@/shared/domain/access";

/** D154: the areas whose people can turn the second step on (and whose verification pages these are). Not the super admin (D120). */
export const VERIFICATION_AREAS: readonly Area[] = ["rede", "escola", "parceiro", "membro"];
