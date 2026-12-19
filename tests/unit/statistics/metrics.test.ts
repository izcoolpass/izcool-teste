import { describe, expect, it, vi } from "vitest";
import { confirmHit, lookupHits } from "@/modules/counter/application/refusal-metrics";
import type { LookupCard } from "@/modules/counter/application/ports";
import { searchHits } from "@/modules/offers/application/interest-metrics";
import { saveRoleVisibility, type MetricsStore } from "@/modules/statistics/application/metrics";
import { canOffer, choicesOf, overridesFor, visibleTo } from "@/modules/statistics/domain/metric-visibility";
import { FLOWS } from "@/modules/statistics/infrastructure/metrics/flows";
import { HEALTH_METRICS, STOCKS } from "@/modules/statistics/infrastructure/metrics/stocks";
import { isMetricKey, METRIC_KEYS, METRIC_ROLES, metricDef } from "@/shared/domain/metrics";

const keysOf = (kind: string) => METRIC_KEYS.filter((k) => metricDef(k).kind === kind).sort();

describe("metric catalog (D174)", () => {
  it("every calculated metric has a query, and every query has an entry", () => {
    expect(Object.keys(FLOWS).sort()).toEqual(keysOf("flow"));
    expect([...Object.keys(STOCKS), ...HEALTH_METRICS].sort()).toEqual(keysOf("stock"));
  });

  it("a query fills exactly the details and the tenants its entry promises", () => {
    for (const [key, source] of Object.entries({ ...FLOWS, ...STOCKS })) {
      if (!isMetricKey(key)) throw new Error(key);
      const def = metricDef(key);
      expect(Object.keys(source.dims ?? {}).sort(), key).toEqual(Object.keys(def.dims).sort());
      if (def.scope === "platform") continue;
      expect([Boolean(source.school), Boolean(source.partner)], key).toEqual([def.scope !== "partner", def.scope !== "school"]);
    }
  });

  it("keys fit the database checks, and an average divides by a metric of the same kind", () => {
    for (const key of METRIC_KEYS) {
      const def = metricDef(key);
      expect(key).toMatch(/^[a-z0-9_]+\.[a-z0-9_]{1,40}$/);
      for (const dim of Object.keys(def.dims)) expect(dim).toMatch(/^[a-z_]{1,30}$/);
      if (def.per) expect(isMetricKey(def.per) && metricDef(def.per).kind, key).toBe(def.kind);
    }
  });
});

describe("who sees what", () => {
  it("never offers a platform metric, nor one whose rows do not name the role's tenant", () => {
    for (const role of METRIC_ROLES) expect(choicesOf(role).some((c) => metricDef(c.metric).scope === "platform")).toBe(false);
    expect(canOffer("partner_owner", "carteirinhas.ativas")).toBe(false);
    expect(canOffer("school_admin", "balcao.turnos")).toBe(false);
  });

  it("starts from the default: the secretaria sees nothing, the store sees refusals, the school sees opened offers but not purchases", () => {
    expect(visibleTo("school_staff", []).size).toBe(0);
    expect(visibleTo("partner_owner", []).has("balcao.recusas|motivo")).toBe(true);
    expect(visibleTo("school_admin", []).has("ofertas.abertas")).toBe(true);
    expect(visibleTo("school_admin", []).has("uso.compras")).toBe(false);
  });

  it("stores only the differences and reads them back; hiding a metric hides its details", () => {
    const on = visibleTo("school_admin", []);
    expect(overridesFor("school_admin", on)).toEqual([]);
    on.delete("uso.registros|hora");
    expect(overridesFor("school_admin", on)).toEqual([{ role: "school_admin", metric: "uso.registros", dimension: "hora", visible: false }]);
    expect(visibleTo("school_admin", overridesFor("school_admin", on))).toEqual(on);
    const hidden = visibleTo("school_admin", [{ role: "school_admin", metric: "uso.registros", dimension: "", visible: false }]);
    expect([...hidden].filter((id) => id.startsWith("uso.registros"))).toEqual([]);
  });

  it("only the super admin saves, and ids outside the role's choices are dropped", async () => {
    const saveVisibility = vi.fn<MetricsStore["saveVisibility"]>(async () => "saved");
    const store = { saveVisibility } as unknown as MetricsStore;
    const raw = { role: "school_staff", visible: ["uso.registros", "seguranca.eventos", "balcao.turnos", "x"] };
    expect((await saveRoleVisibility(store, { accountId: "a", isSuperAdmin: false }, raw)).success).toBe(false);
    expect((await saveRoleVisibility(store, { accountId: "a", isSuperAdmin: true }, { ...raw, role: "super_admin" })).success).toBe(false);
    expect(saveVisibility).not.toHaveBeenCalled();
    expect(await saveRoleVisibility(store, { accountId: "a", isSuperAdmin: true }, raw)).toEqual({ success: true, data: { visible: 1 } });
    expect(saveVisibility.mock.calls[0]![2]).toEqual([{ role: "school_staff", metric: "uso.registros", dimension: "", visible: true }]);
  });
});

describe("live hits", () => {
  const card = (problems: string[], verdicts: unknown[]) => ({ memberId: "m", schoolId: "s", problems, offers: verdicts.map((verdict, i) => ({ benefitId: `b${i}`, verdict })) }) as unknown as LookupCard;

  it("a card with a problem is one refusal, whatever its offers; a good card counts the offers that do not fit", () => {
    const no = { ok: false, reason: "fora_do_horario" };
    expect(lookupHits([card(["foto_pendente", "carteirinha_vencida"], [no])], "p")).toEqual([{ metric: "balcao.recusas", schoolId: "s", partnerId: "p", details: { motivo: "foto_pendente" }, once: "m|p|foto_pendente" }]);
    expect(lookupHits([card([], [{ ok: true }, no])], "p")).toMatchObject([{ metric: "balcao.ofertas_fora", benefitId: "b1" }]);
  });

  it("a refusal for the photo says which case it was; any other refusal does not", () => {
    const details = (problem: string, missingPhoto: LookupCard["missingPhoto"]) => lookupHits([{ ...card([problem], []), missingPhoto }], "p").map((h) => h.details);
    for (const state of ["never_sent", "pending", "rejected"] as const) expect(details("foto_pendente", state)).toEqual([{ motivo: "foto_pendente", foto: state }]);
    // D183: still counted when the attendant may waive it.
    expect(lookupHits([{ ...card(["foto_pendente"], []), missingPhoto: "pending", courtesy: "foto_pendente" }], "p")).toHaveLength(1);
    expect(details("matricula_cancelada", "never_sent")).toEqual([{ motivo: "matricula_cancelada" }]);
  });

  it("a card the attendant may still waive is not a refusal yet, and one reason on two offers is two refusals", () => {
    expect(lookupHits([{ ...card(["aluno_suspenso"], []), courtesy: "aluno_suspenso" }], "p")).toEqual([]);
    const once = (benefit: string, reason: "esgotado" | "foto_pendente") => confirmHit("m", benefit, "p", reason).once;
    expect(once("a", "esgotado")).not.toBe(once("b", "esgotado"));
    expect(once("a", "foto_pendente")).toBe("m|p|foto_pendente");
  });

  it("a search never carries its text, and an unknown category is not counted", () => {
    const viewer = { accountId: "a", schoolId: "s" };
    const hits = searchHits(viewer, { q: "maria silva", category: "" }, 0, []);
    expect(hits.map((h) => h.metric)).toEqual(["busca.pessoas", "busca.sem_resultado"]);
    expect(JSON.stringify(hits)).not.toContain("maria");
    expect(searchHits(viewer, { q: "pi", category: "inventada" }, 0, [{ id: "alimentacao" }])).toEqual([]);
  });
});
