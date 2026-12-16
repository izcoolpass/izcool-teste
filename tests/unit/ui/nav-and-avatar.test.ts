import { describe, expect, it } from "vitest";
import { NAV_BY_AREA } from "@/shared/config/navigation";
import { AREAS } from "@/shared/domain/access";
import { initials } from "@/shared/ui/avatar";
import { isActive } from "@/shared/ui/shell/nav-link";

describe("isActive", () => {
  it("matches the section and its children, not siblings with a shared prefix", () => {
    expect(isActive("/instituicao/membros/novo", { href: "/instituicao/membros" as never })).toBe(true);
    expect(isActive("/instituicao/membros", { href: "/instituicao/membros" as never })).toBe(true);
    expect(isActive("/instituicao/alunosx", { href: "/instituicao/membros" as never })).toBe(false);
  });
  it("supports exact matching for section roots", () => {
    expect(isActive("/instituicao/membros", { href: "/instituicao" as never, exact: true })).toBe(false);
    expect(isActive("/instituicao", { href: "/instituicao" as never, exact: true })).toBe(true);
  });
  it("D171: an entry can stand for other sections, or leave out nested ones that have their own entry", () => {
    const moderation = { href: "/instituicao/moderacao" as never, also: ["/instituicao/fotos"] };
    expect(isActive("/instituicao/fotos", moderation)).toBe(true);
    expect(isActive("/instituicao/fotosx", moderation)).toBe(false);
    const security = { href: "/admin/seguranca" as never, except: ["/admin/seguranca/auditoria"] };
    expect(isActive("/admin/seguranca/some-event", security)).toBe(true);
    expect(isActive("/admin/seguranca/auditoria", security)).toBe(false);
  });
  it("D171: every address of every menu highlights exactly one entry", () => {
    for (const area of AREAS) {
      const items = NAV_BY_AREA[area].flatMap((g) => g.items);
      for (const { href } of items) expect(items.filter((i) => isActive(href, i)).map((i) => i.href), href).toEqual([href]);
    }
  });
});

describe("initials", () => {
  it.each([
    ["Ana Beatriz Souza", "AS"],
    ["  maria  ", "M"],
    ["", ""],
  ])("%j → %j", (name, out) => expect(initials(name)).toBe(out));
});
