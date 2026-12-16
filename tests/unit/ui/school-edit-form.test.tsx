import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SchoolEditForm } from "@/modules/tenancy/ui/school-edit-form";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined }) }));

const school = {
  id: "00000000-0000-4000-8000-000000000001", status: "active", activeMembers: 0, totalMembers: 0,
  kind: "school" as const, name: "Colégio Sol", city: "Recife", state: "PE", planId: "p1", networkId: null,
  whatsapp: null, memberLimit: 500, slug: "colegio-sol", memberCodePrefix: "SOL",
  plans: [{ id: "p1", name: "Básico", maxMembers: 500 }], networks: [],
};
const render = (initialTab?: string) =>
  renderToStaticMarkup(<SchoolEditForm school={school} action={async () => null} doneHref="/admin/instituicoes" initialTab={initialTab} dependents={<p>switches</p>} />);

describe("school edit form: tabs keep every field mounted", () => {
  it("posts the fields of hidden tabs with the one form", () => {
    const html = render("plano");
    for (const name of ["name", "city", "memberLimit", "slug", "memberCodePrefix", "reason", "schoolId"]) expect(html).toContain(`name="${name}"`);
    expect(html).toContain("switches");
    expect(html).toContain("Salvar alterações");
    expect(html).toContain("Nenhuma alteração ainda");
  });

  it("only the tab from the URL is visible", () => {
    const html = render("plano");
    const panels = html.match(/<div[^>]*data-inert:hidden[^>]*>/g) ?? [];
    expect(panels).toHaveLength(4);
    const visible = panels.filter((p) => !p.includes('data-inert="true"'));
    expect(visible).toHaveLength(1);
    expect(visible[0]).toContain("tabpanel-plano");
  });
});
