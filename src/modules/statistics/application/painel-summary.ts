import type { Route } from "next";
import type { ClientTerms } from "@/shared/domain/client-terms";
import { growth } from "../domain/statistics";
import type { NpsRow } from "./ports";

/**
 * The home "Painel" of a store owner and of a school/company (owner feedback on D137): a few headline numbers,
 * each with the href of the page that has the full data. Counts and sums only: never a member's name or CPF.
 * "This month" starts on the 1st in the client's time zone (the school's; São Paulo for a store).
 */

/** What the store's SQL read returns. Money in cents. */
export interface StorePainelFacts {
  usesThisMonth: number;
  /** The whole previous month. */
  usesLastMonth: number;
  /** The previous month up to the same elapsed time as this one (the fair base for the variation). */
  usesLastMonthToDate: number;
  savedThisMonthCents: number;
  /** Active and approved by the school. */
  activeOffers: number;
  /** Sent to a school and not yet decided (archived ones left out). */
  offersAwaitingApproval: number;
  activePartnerships: number;
  /** Parcerias a school proposed that the store has not answered. */
  pendingInvites: number;
  activeAttendants: number;
  /** Newest first, at most 5 approved uses. `at` is the instant; show it in `timeZone` (the school's). */
  lastUses: { id: string; at: Date; timeZone: string; schoolName: string | null; benefitTitle: string | null }[];
}

export interface StorePainelSummary {
  /** `variation` is a ratio (0.25 = +25%) against `usesLastMonthToDate`; null when last month had none by now. */
  uses: { thisMonth: number; lastMonth: number; variation: number | null; savedThisMonthCents: number; href: Route };
  offers: { active: number; awaitingApproval: number; href: Route };
  partnerships: { active: number; pendingInvites: number; href: Route };
  attendants: { active: number; href: Route };
  /** D152: only with at least MIN_NPS_ANSWERS answers in the last 30 days; null otherwise. */
  nps: { score: number; answers: number; href: Route } | null;
  lastUses: { rows: StorePainelFacts["lastUses"]; href: Route };
  statisticsHref: Route;
}

export function storePainelSummary(f: StorePainelFacts, nps: NpsRow | null): StorePainelSummary {
  return {
    uses: { thisMonth: f.usesThisMonth, lastMonth: f.usesLastMonth, variation: growth(f.usesThisMonth, f.usesLastMonthToDate), savedThisMonthCents: f.savedThisMonthCents, href: "/parceiro/historico" },
    offers: { active: f.activeOffers, awaitingApproval: f.offersAwaitingApproval, href: "/parceiro/ofertas" },
    partnerships: { active: f.activePartnerships, pendingInvites: f.pendingInvites, href: "/parceiro/instituicoes" },
    attendants: { active: f.activeAttendants, href: "/parceiro/equipe" },
    nps: nps ? { score: nps.score, answers: nps.answers, href: "/parceiro/estatisticas" } : null,
    lastUses: { rows: f.lastUses, href: "/parceiro/historico" },
    statisticsHref: "/parceiro/estatisticas",
  };
}

/** What the school's SQL read returns. Active cards by kind; the plan limit counts students and employees only. */
export interface SchoolPainelFacts {
  memberLimit: number;
  students: number;
  employees: number;
  dependents: number;
  /** Active cards (every kind) and those with an account. */
  activeCards: number;
  activatedCards: number;
  activePartners: number;
  usesThisMonth: number;
  savedThisMonthCents: number;
}

/** The school's queues, as `schoolPendingWork` (membership) counts them. */
export interface SchoolQueueCounts {
  photos: number;
  changeRequests: number;
  offersToReview: number;
  dependentRequests: number;
}

export interface SchoolPainelSummary {
  members: {
    /** Students and employees (one "colaboradores" row in a company); dependents only when there are any. */
    byKind: { kind: "student" | "employee" | "dependent"; label: string; count: number; href: Route }[];
    /** Students + employees, against the plan's limit. */
    counted: number;
    limit: number;
  };
  /** `rate` is activated / active cards (0 to 1); null without active cards. */
  activation: { activated: number; active: number; rate: number | null; href: Route };
  queues: {
    photos: { count: number; href: Route };
    changeRequests: { count: number; href: Route };
    dependentRequests: { count: number; href: Route };
    /** Null for the office (school_staff): only the coordination decides on offers. */
    offersToReview: { count: number; href: Route } | null;
  };
  partners: { active: number; href: Route };
  uses: { thisMonth: number; savedThisMonthCents: number; href: Route };
}

export function schoolPainelSummary(f: SchoolPainelFacts, q: SchoolQueueCounts, t: ClientTerms, moderatesOffers: boolean): SchoolPainelSummary {
  const byKind: SchoolPainelSummary["members"]["byKind"] =
    t.kind === "company"
      ? [{ kind: "employee", label: t.Employees, count: f.students + f.employees, href: "/instituicao/membros" }]
      : [
          { kind: "student", label: t.Students, count: f.students, href: "/instituicao/membros?tipo=student" },
          { kind: "employee", label: t.Employees, count: f.employees, href: "/instituicao/membros?tipo=employee" },
        ];
  if (f.dependents > 0) byKind.push({ kind: "dependent", label: "Dependentes", count: f.dependents, href: "/instituicao/dependentes" });
  return {
    members: { byKind, counted: f.students + f.employees, limit: f.memberLimit },
    activation: { activated: f.activatedCards, active: f.activeCards, rate: f.activeCards > 0 ? f.activatedCards / f.activeCards : null, href: "/instituicao/estatisticas" },
    queues: {
      photos: { count: q.photos, href: "/instituicao/fotos" },
      changeRequests: { count: q.changeRequests, href: "/instituicao/solicitacoes" },
      dependentRequests: { count: q.dependentRequests, href: "/instituicao/dependentes" },
      offersToReview: moderatesOffers ? { count: q.offersToReview, href: "/instituicao/ofertas" } : null,
    },
    partners: { active: f.activePartners, href: "/instituicao/parceiros" },
    uses: { thisMonth: f.usesThisMonth, savedThisMonthCents: f.savedThisMonthCents, href: "/instituicao/estatisticas" },
  };
}
