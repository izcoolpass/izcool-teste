import { describe, expect, it } from "vitest";
import {
  canMove, decideDependentInput, isAdultOn, layoutOf, pickSlot, removeDependentInput, requestDependentInput, setDependentsEnabledInput, slotViews,
  type SlotFact, type SlotRow,
} from "@/modules/dependents/domain/dependent";

const TODAY = "2026-11-29";
const FORM = { fullName: "  Ana   Souza ", cpf: "529.982.247-25", birthDate: "10/03/2014", relationship: "filho", relationshipNote: "", email: "" };
const MEMBER = "66666666-6666-4666-8666-666666666666";

describe("isAdultOn", () => {
  it("the 18th birthday itself is already adult", () => {
    expect(isAdultOn("2008-11-29", TODAY)).toBe(true);
    expect(isAdultOn("2008-11-30", TODAY)).toBe(false);
    expect(isAdultOn("2008-02-29", "2026-02-28")).toBe(true); // 29 Feb falls on 28 Feb in a common year
  });
});

describe("requestDependentInput", () => {
  const parse = (over: Record<string, string> = {}) => requestDependentInput(TODAY).safeParse({ ...FORM, ...over });

  it("normalises a minor: name spaces, CPF digits, ISO date, no e-mail kept", () => {
    const r = parse({ email: "pai@exemplo.com" });
    expect(r.success && r.data).toEqual({
      fullName: "Ana Souza", cpf: "52998224725", birthDate: "2014-03-10", relationship: "filho", relationshipNote: null, email: null, adult: false,
    });
  });

  it("an adult needs a valid e-mail, which is lowercased", () => {
    const bad = parse({ birthDate: "10/03/2000" });
    expect(bad.success).toBe(false);
    expect(Object.keys(bad.error!.flatten().fieldErrors)).toEqual(["email"]);
    const good = parse({ birthDate: "10/03/2000", email: " Ana@Exemplo.COM " });
    expect(good.success && good.data).toMatchObject({ adult: true, email: "ana@exemplo.com" });
  });

  it("the cut-off follows the school day: 18 today is adult, 18 tomorrow is not", () => {
    expect(parse({ birthDate: "29/11/2008" }).success).toBe(false);
    expect(parse({ birthDate: "30/11/2008" }).success).toBe(true);
  });

  it("refuses an invalid CPF, a future or impossible birth date and an unknown relationship", () => {
    const bad = parse({ cpf: "111.111.111-11", birthDate: "31/02/2014", relationship: "vizinho" });
    expect(Object.keys(bad.error!.flatten().fieldErrors).sort()).toEqual(["birthDate", "cpf", "relationship"]);
    expect(parse({ birthDate: "01/01/2030" }).success).toBe(false);
  });

  it("'outro' needs a description of 2 to 80 characters, other relationships drop it", () => {
    expect(parse({ relationship: "outro" }).success).toBe(false);
    expect(parse({ relationship: "outro", relationshipNote: "x".repeat(81) }).success).toBe(false);
    const other = parse({ relationship: "outro", relationshipNote: " vizinha " });
    expect(other.success && other.data.relationshipNote).toBe("vizinha");
    expect(parse({ relationship: "pai", relationshipNote: "ignorado" })).toMatchObject({ data: { relationshipNote: null } });
  });

  it("every relationship of the database enum is accepted", () => {
    for (const r of ["conjuge", "filho", "mae", "genro_nora", "colega_republica"]) expect(parse({ relationship: r }).success).toBe(true);
  });
});

describe("decide, remove and switch inputs", () => {
  it("a refusal needs a reason of 3 characters or more; an approval needs none", () => {
    expect(decideDependentInput.safeParse({ memberId: MEMBER, decision: "reject", reason: "no" }).success).toBe(false);
    expect(decideDependentInput.safeParse({ memberId: MEMBER, decision: "reject", reason: "Documento ilegível" }).success).toBe(true);
    expect(decideDependentInput.safeParse({ memberId: MEMBER, decision: "approve", reason: "" }).success).toBe(true);
    // The approve dialog sends no reason field at all (formTexts skips absent names).
    expect(decideDependentInput.safeParse({ memberId: MEMBER, decision: "approve" }).success).toBe(true);
    expect(decideDependentInput.safeParse({ memberId: MEMBER, decision: "reject" }).success).toBe(false);
    expect(decideDependentInput.safeParse({ memberId: "x", decision: "approve", reason: "" }).success).toBe(false);
  });

  it("removal needs a reason", () => {
    expect(removeDependentInput.safeParse({ memberId: MEMBER, reason: "" }).success).toBe(false);
    expect(removeDependentInput.safeParse({ memberId: MEMBER, reason: "Mudou de cidade" }).success).toBe(true);
  });

  it("the platform switch parses the flag and needs a reason of 10 characters", () => {
    expect(setDependentsEnabledInput.parse({ schoolId: MEMBER, enabled: "true", reason: "Contrato assinado em 2026" })).toMatchObject({ enabled: true });
    expect(setDependentsEnabledInput.safeParse({ schoolId: MEMBER, enabled: "talvez", reason: "Contrato assinado em 2026" }).success).toBe(false);
    expect(setDependentsEnabledInput.safeParse({ schoolId: MEMBER, enabled: "false", reason: "curto" }).success).toBe(false);
  });
});

describe("canMove", () => {
  it("mirrors the database transitions", () => {
    expect(canMove("pending", "approved")).toBe(true);
    expect(canMove("pending", "rejected")).toBe(true);
    expect(canMove("pending", "removed")).toBe(true);
    expect(canMove("approved", "removed")).toBe(true);
    expect(canMove("approved", "rejected")).toBe(false);
    expect(canMove("rejected", "pending")).toBe(true);
    expect(canMove("removed", "pending")).toBe(true);
    expect(canMove("rejected", "approved")).toBe(false);
  });
});

const slot = (index: number, over: Partial<SlotFact> = {}): SlotFact => ({
  id: `slot-${index}`, index, type: index <= 2 ? "free" : "paid", live: false, locked: false, lockedUntil: null, ...over,
});

describe("pickSlot", () => {
  it("takes the first free slot, whatever the order of the rows", () => {
    expect(pickSlot([slot(2), slot(1), slot(3), slot(4)])).toEqual({ kind: "slot", slotId: "slot-1" });
    expect(pickSlot([slot(1, { live: true }), slot(2), slot(3), slot(4)])).toEqual({ kind: "slot", slotId: "slot-2" });
  });

  it("never picks a paid slot: 'paid_only' when the free ones are taken", () => {
    expect(pickSlot([slot(1, { live: true }), slot(2, { live: true }), slot(3), slot(4)])).toEqual({ kind: "paid_only" });
  });

  it("a slot still locked (D10) is not offered; the answer carries the earliest end of the lock", () => {
    const facts = [slot(1, { locked: true, lockedUntil: "2027-05-29T00:00:00Z" }), slot(2, { locked: true, lockedUntil: "2027-03-01T00:00:00Z" }), slot(3)];
    expect(pickSlot(facts)).toEqual({ kind: "locked", until: "2027-03-01T00:00:00Z" });
    expect(pickSlot([slot(1, { locked: true, lockedUntil: "2027-05-29T00:00:00Z" }), slot(2)])).toEqual({ kind: "slot", slotId: "slot-2" });
  });

  it("'full' when the school has no slot to offer at all", () => {
    expect(pickSlot([])).toEqual({ kind: "full" });
    expect(pickSlot([slot(1, { live: true }), slot(2, { live: true })])).toEqual({ kind: "full" });
  });
});

describe("layoutOf and slotViews", () => {
  it("caps the layout at 4 slots, free first", () => {
    expect(layoutOf(2, 2)).toEqual({ free: 2, paid: 2 });
    expect(layoutOf(3, 5)).toEqual({ free: 3, paid: 1 });
    expect(layoutOf(9, 9)).toEqual({ free: 4, paid: 0 });
    expect(layoutOf(-1, 2)).toEqual({ free: 0, paid: 2 });
  });

  it("shows every slot of the layout even before its row exists; paid ones are 'soon'", () => {
    expect(slotViews({ free: 2, paid: 2 }, []).map((v) => [v.index, v.type, v.state])).toEqual([[1, "free", "available"], [2, "free", "available"], [3, "paid", "soon"], [4, "paid", "soon"]]);
  });

  it("an occupant, then a lock, decide the state; the lock end only shows while it runs", () => {
    const rows: SlotRow[] = [
      { index: 1, type: "free", locked: true, lockedUntil: "2027-05-29T00:00:00Z", occupant: { memberId: MEMBER, status: "approved" } },
      { index: 2, type: "free", locked: true, lockedUntil: "2027-03-01T00:00:00Z", occupant: null },
    ];
    expect(slotViews({ free: 2, paid: 0 }, rows)).toEqual([
      { index: 1, type: "free", state: "approved", lockedUntil: "2027-05-29T00:00:00Z", memberId: MEMBER },
      { index: 2, type: "free", state: "locked", lockedUntil: "2027-03-01T00:00:00Z", memberId: null },
    ]);
  });
});

describe("relationshipText", () => {
  it("adds the note when there is one", async () => {
    const { relationshipText } = await import("@/modules/dependents/domain/dependent");
    expect(relationshipText("filho", null)).toBe("Filho(a)");
    expect(relationshipText("outro", "vizinho")).toBe("Outro (vizinho)");
  });
});
