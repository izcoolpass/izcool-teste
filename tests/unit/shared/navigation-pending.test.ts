import { describe, expect, it } from "vitest";
import { NAV_BY_AREA, PENDING_ROUTE, pendingByHref, pendingTotal, withBadges } from "@/shared/config/navigation";
import { AREAS } from "@/shared/domain/access";
import { pendingLabel } from "@/shared/ui/badge";

const hrefsOf = (area: (typeof AREAS)[number]) => NAV_BY_AREA[area].flatMap((g) => g.items.map((i) => i.href as string));

describe("pendingByHref", () => {
  it("maps each kind of waiting work to its entry and drops what is not waiting", () => {
    expect(pendingByHref({ photos: 3, changeRequests: 0, offersToReview: 12 })).toEqual({ "/instituicao/moderacao": 3, "/instituicao/ofertas": 12 });
    // D171: the three member queues share one entry, marked with their sum.
    expect(pendingByHref({ photos: 3, changeRequests: 2, dependentRequests: 1 })).toEqual({ "/instituicao/moderacao": 6 });
    expect(pendingByHref({ partnershipInvites: 1, offersReturned: 2 })).toEqual({ "/parceiro/instituicoes": 1, "/parceiro/ofertas": 2 });
    expect(pendingByHref({ ownPhoto: 1 })).toEqual({ "/carteirinha/foto": 1 });
    expect(pendingByHref({})).toEqual({});
  });

  it("treats anything that is not a positive whole number as no mark", () => {
    expect(pendingByHref({ photos: -2, changeRequests: Number.NaN, offersToReview: 0.4, storesAwaiting: 2.9 })).toEqual({ "/admin/parceiros": 2 });
    expect(pendingByHref({ photos: "4" as unknown as number, changeRequests: null as unknown as number })).toEqual({ "/instituicao/moderacao": 4 });
  });

  it("every marked route is an entry of exactly one area's menu", () => {
    const all = AREAS.flatMap(hrefsOf);
    for (const href of Object.values(PENDING_ROUTE)) expect(all.filter((h) => h === href)).toEqual([href]);
  });
});

describe("pendingTotal", () => {
  it("sums only what waits behind the area's own menu", () => {
    const byHref = pendingByHref({ photos: 3, changeRequests: 2, partnershipInvites: 5 });
    expect(pendingTotal(byHref, NAV_BY_AREA.escola)).toBe(5);
    expect(pendingTotal(byHref, NAV_BY_AREA.parceiro)).toBe(5);
    expect(pendingTotal(byHref, NAV_BY_AREA.rede)).toBe(0);
    expect(pendingTotal({}, NAV_BY_AREA.escola)).toBe(0);
  });
});

describe("withBadges", () => {
  const marked = (area: (typeof AREAS)[number]) =>
    withBadges(NAV_BY_AREA[area], (href) => `mark:${href}`).flatMap((g) => g.items).filter((i) => i.badge !== undefined).map((i) => [i.href, i.badge]);

  it("marks only the entries where work can wait, for each area", () => {
    expect(marked("escola")).toEqual([
      ["/instituicao/moderacao", "mark:/instituicao/moderacao"],
      ["/instituicao/ofertas", "mark:/instituicao/ofertas"],
      ["/instituicao/notificacoes", "mark:/instituicao/notificacoes"],
    ]);
    expect(marked("rede").map(([href]) => href)).toEqual(["/rede/notificacoes"]);
    expect(marked("parceiro").map(([href]) => href)).toEqual(["/parceiro/ofertas", "/parceiro/instituicoes", "/parceiro/notificacoes"]);
    expect(marked("admin").map(([href]) => href)).toEqual(["/admin/parceiros", "/admin/encerramentos"]);
    expect(marked("membro").map(([href]) => href)).toEqual(["/carteirinha/notificacoes", "/carteirinha/foto"]);
  });

  it("returns the same groups when the area has nothing to mark, and never touches the config", () => {
    const plain = [{ items: [{ href: "/rede" as const, label: "Minhas unidades", icon: null }] }];
    expect(withBadges(plain, () => "x")).toBe(plain);
    expect(withBadges(NAV_BY_AREA.escola, () => "x")).not.toBe(NAV_BY_AREA.escola);
    expect(NAV_BY_AREA.escola.flatMap((g) => g.items).every((i) => i.badge === undefined)).toBe(true);
  });

  it("keeps the order and the other fields of every entry", () => {
    const strip = (groups: typeof NAV_BY_AREA.escola) => groups.flatMap((g) => g.items.map((i) => [i.href, i.label, i.exact ?? false]));
    expect(strip(withBadges(NAV_BY_AREA.escola, () => "x"))).toEqual(strip(NAV_BY_AREA.escola));
  });
});

describe("pendingLabel", () => {
  it("reads the count in Portuguese, singular and plural", () => {
    expect(pendingLabel(1)).toBe("1 pendente");
    expect(pendingLabel(3)).toBe("3 pendentes");
    expect(pendingLabel(12)).toBe("12 pendentes");
  });
});
