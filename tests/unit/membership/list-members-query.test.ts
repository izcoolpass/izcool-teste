import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { listMembersQuery } from "@/modules/membership/domain/member";
import { memberListSql } from "@/modules/membership/infrastructure/member-queries";

describe("listMembersQuery (URL of the members list)", () => {
  it("defaults to name order, ascending, no photo or access filter", () => {
    expect(listMembersQuery.parse({})).toEqual({ q: "", status: "", page: 1, ordem: "nome", sentido: "asc", foto: "", acesso: "" });
  });

  it("keeps valid sort and filter values", () => {
    expect(listMembersQuery.parse({ ordem: "foto", sentido: "desc", foto: "recusada", acesso: "nao_ativado" })).toMatchObject({ ordem: "foto", sentido: "desc", foto: "recusada", acesso: "nao_ativado" });
  });

  it("falls back to the defaults on unknown or repeated values instead of failing", () => {
    const r = listMembersQuery.safeParse({ ordem: "full_name; drop table x", sentido: ["asc", "desc"], foto: "missing", acesso: "yes" });
    expect(r.success).toBe(true);
    expect(r.data).toMatchObject({ ordem: "nome", sentido: "asc", foto: "", acesso: "" });
  });
});

describe("memberListSql", () => {
  const render = (q: Record<string, string>) => {
    const parts = memberListSql(listMembersQuery.parse(q), "digest");
    return new PgDialect().sqlToQuery(sql`${parts.joins} where true ${parts.where} order by ${parts.order}`);
  };

  it("joins nothing for the default list", () => {
    const { sql: text, params } = render({});
    expect(text).not.toMatch(/member_photos|student_details/);
    expect(text).toMatch(/order by m\.full_name asc nulls last, m\.full_name, m\.id$/);
    expect(params).toEqual([]);
  });

  it("joins only what the search, filter or sort reads", () => {
    expect(render({ foto: "pendente" }).sql).toMatch(/member_photos/);
    expect(render({ foto: "pendente" }).sql).not.toMatch(/student_details/);
    expect(render({ ordem: "detalhe" }).sql).toMatch(/student_details/);
    expect(render({ ordem: "detalhe" }).sql).not.toMatch(/member_photos/);
    const search = render({ q: "Médio" });
    expect(search.sql).toMatch(/sd\.course ilike .* ed\.department ilike/s);
    expect(search.params).toContain("%Médio%");
    expect(search.params).toContain("digest");
  });

  it("sends filter values as bind parameters and maps them to photo states", () => {
    const r = render({ foto: "recusada", acesso: "ativado", status: "active" });
    expect(r.params).toEqual(expect.arrayContaining(["rejected", "active"]));
    expect(r.sql).toMatch(/m\.account_id is not null/);
    expect(render({ acesso: "nao_ativado" }).sql).toMatch(/m\.account_id is null/);
  });

  it("orders by a whitelisted fragment in the asked direction", () => {
    expect(render({ ordem: "carteirinha", sentido: "desc" }).sql).toMatch(/order by m\.member_code desc nulls last, m\.full_name, m\.id$/);
    expect(render({ ordem: "situacao" }).sql).toMatch(/order by m\.status asc/);
  });
});
