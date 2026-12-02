import { areaOf, type Profile } from "./profiles";

/** D157: what the guard hands the pages while a super admin looks at the app as someone else. */
export interface ImpersonationInfo {
  /** `app.impersonation_sessions.id` */
  id: string;
  adminAccountId: string;
  adminName: string;
  targetName: string;
  expiresAt: Date;
  reason: string;
}

/** Any profile outside the admin area can be viewed; a super admin never is (the database refuses it too). */
export function impersonableProfiles(profiles: readonly Profile[]): Profile[] {
  return profiles.filter((p) => areaOf(p) !== "admin");
}

const CLOCK = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** Banner text for the end of the window: "até 14:32", in Brazil time whatever the server's zone. */
export function untilLabel(expiresAt: Date): string {
  return `até ${CLOCK.format(expiresAt)}`;
}
