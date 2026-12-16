import { describe, expect, it } from "vitest";
import { schoolPainelSummary, storePainelSummary, type SchoolPainelFacts, type StorePainelFacts } from "@/modules/statistics/application/painel-summary";
import { clientTerms } from "@/shared/domain/client-terms";

const store: StorePainelFacts = {
  usesThisMonth: 15, usesLastMonth: 40, usesLastMonthToDate: 12, savedThisMonthCents: 4550,
  activeOffers: 3, offersAwaitingApproval: 1, activePartnerships: 2, pendingInvites: 1, activeAttendants: 4,
  lastUses: [{ id: "u1", at: new Date("2026-12-10T15:00:00Z"), timeZone: "America/Sao_Paulo", schoolName: "Escola A", benefitTitle: "Almoço 20%" }],
};

describe("store Painel summary", () => {
  it("compares this month with last month up to the same day and links each block to its page", () => {
    const s = storePainelSummary(store, null);
    expect(s.uses).toEqual({ thisMonth: 15, lastMonth: 40, variation: 0.25, savedThisMonthCents: 4550, href: "/parceiro/historico" });
    expect(s.offers).toEqual({ active: 3, awaitingApproval: 1, href: "/parceiro/ofertas" });
    expect(s.partnerships).toEqual({ active: 2, pendingInvites: 1, href: "/parceiro/instituicoes" });
    expect(s.attendants).toEqual({ active: 4, href: "/parceiro/equipe" });
    expect(s.lastUses).toEqual({ rows: store.lastUses, href: "/parceiro/historico" });
    expect(s.statisticsHref).toBe("/parceiro/estatisticas");
  });

  it("has no variation when last month had no use by now, and no NPS without the read (D152)", () => {
    const s = storePainelSummary({ ...store, usesLastMonthToDate: 0 }, null);
    expect(s.uses.variation).toBeNull();
    expect(s.nps).toBeNull();
  });

  it("carries the NPS when the read returns one", () => {
    expect(storePainelSummary(store, { id: "p", name: "Loja", answers: 7, score: 43 }).nps).toEqual({ score: 43, answers: 7, href: "/parceiro/estatisticas" });
  });
});

const school: SchoolPainelFacts = {
  memberLimit: 200, students: 120, employees: 10, dependents: 0, activeCards: 130, activatedCards: 65,
  activePartners: 5, usesThisMonth: 33, savedThisMonthCents: 12000,
};
const queues = { photos: 2, changeRequests: 1, offersToReview: 4, dependentRequests: 0 };

describe("school Painel summary", () => {
  it("counts students and employees against the plan limit, with the school's words and pages", () => {
    const s = schoolPainelSummary(school, queues, clientTerms("school"), true);
    expect(s.members).toEqual({
      byKind: [
        { kind: "student", label: "Alunos", count: 120, href: "/instituicao/membros?tipo=student" },
        { kind: "employee", label: "Funcionários", count: 10, href: "/instituicao/membros?tipo=employee" },
      ],
      counted: 130,
      limit: 200,
    });
    expect(s.activation).toEqual({ activated: 65, active: 130, rate: 0.5, href: "/instituicao/estatisticas" });
    expect(s.queues.offersToReview).toEqual({ count: 4, href: "/instituicao/ofertas" });
    expect(s.queues.photos).toEqual({ count: 2, href: "/instituicao/fotos" });
    expect(s.partners).toEqual({ active: 5, href: "/instituicao/parceiros" });
    expect(s.uses).toEqual({ thisMonth: 33, savedThisMonthCents: 12000, href: "/instituicao/estatisticas" });
  });

  it("a company has one 'colaboradores' row; dependents show once there are any", () => {
    const s = schoolPainelSummary({ ...school, dependents: 3 }, queues, clientTerms("company"), true);
    expect(s.members.byKind).toEqual([
      { kind: "employee", label: "Colaboradores", count: 130, href: "/instituicao/membros" },
      { kind: "dependent", label: "Dependentes", count: 3, href: "/instituicao/dependentes" },
    ]);
  });

  it("the office does not get the offers queue, and no card means no activation rate", () => {
    const s = schoolPainelSummary({ ...school, activeCards: 0, activatedCards: 0 }, queues, clientTerms("school"), false);
    expect(s.queues.offersToReview).toBeNull();
    expect(s.activation.rate).toBeNull();
  });
});
