import { describe, expect, it } from "vitest";
import { columnSort } from "@/shared/ui/data-table";
import { nextFilterSearch } from "@/shared/ui/filter-bar";
import { pageOf } from "@/modules/membership/ui/paging";

describe("nextFilterSearch", () => {
  it("keeps sort and other params, sets the changed filter and restarts at page 1", () => {
    const next = new URLSearchParams(nextFilterSearch("?q=ana&ordem=carteirinha&sentido=desc&foto=pendente&page=3", { q: "bia", status: "active" }));
    expect(Object.fromEntries(next)).toEqual({ q: "bia", ordem: "carteirinha", sentido: "desc", foto: "pendente", status: "active" });
  });

  it("removes a filter set to empty", () => {
    expect(nextFilterSearch("q=ana&acesso=ativado", { acesso: "", q: "" })).toBe("");
  });

  it("replaces a stashed CPF marker with plain text", () => {
    expect(nextFilterSearch("busca=cpf&ordem=nome", { q: "maria", busca: "" })).toBe("ordem=nome&q=maria");
  });
});

describe("columnSort", () => {
  const params = { q: "", status: "active", foto: "", acesso: "", ordem: "nome", sentido: "asc" };

  it("flips the direction of the current column and marks it", () => {
    const sort = columnSort("/instituicao/membros", params, "nome");
    expect(sort.direction).toBe("ascending");
    expect(sort.href).toBe("/instituicao/membros?status=active&ordem=nome&sentido=desc");
  });

  it("starts another column ascending, unmarked", () => {
    const sort = columnSort("/instituicao/membros", { ...params, sentido: "desc" }, "foto");
    expect(sort.direction).toBeUndefined();
    expect(new URLSearchParams(sort.href.split("?")[1]).get("sentido")).toBe("asc");
  });

  it("reports a descending current column and drops the page", () => {
    const sort = columnSort("/x", { ordem: "situacao", sentido: "desc", page: "4" }, "situacao");
    expect(sort.direction).toBe("descending");
    expect(sort.href).toBe("/x?ordem=situacao&sentido=asc");
  });
});

describe("pageOf", () => {
  const rows = Array.from({ length: 60 }, (_, i) => i + 1);

  it("slices 25 rows per page", () => {
    expect(pageOf(rows, 2)).toMatchObject({ page: 2, pageCount: 3, from: 26, to: 50 });
    expect(pageOf(rows, 3).rows).toEqual([51, 52, 53, 54, 55, 56, 57, 58, 59, 60]);
  });

  it("clamps the requested page", () => {
    expect(pageOf(rows, 99).page).toBe(3);
    expect(pageOf(rows, 0).page).toBe(1);
  });

  it("gives an empty list one empty page", () => {
    expect(pageOf([], 1)).toEqual({ rows: [], page: 1, pageCount: 1, from: 0, to: 0 });
  });
});
