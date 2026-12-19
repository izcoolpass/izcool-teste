import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { fail, ok } from "@/shared/kernel/result";
import { FormError, type FormState } from "@/shared/ui/form-status";
import { toastStore } from "@/shared/ui/toast-store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const mount = (state: FormState) => {
  const root = createRoot(document.createElement("div"));
  act(() => root.render(<FormError state={state} title="Não foi possível salvar" />));
  act(() => root.unmount());
};
const titles = () => toastStore.getSnapshot().map((t) => t.title);
afterEach(() => toastStore.clear());

describe("FormError toast (D164)", () => {
  it("toasts each refusal once, even when a dialog mounts the old result again", () => {
    const refused = fail("CONFLICT");
    mount(refused);
    mount(refused);
    expect(titles()).toEqual(["Não foi possível salvar"]);
    expect(toastStore.getSnapshot()[0]).toMatchObject({ description: refused.success ? "" : refused.error.message, silent: true });
    mount(fail("CONFLICT"));
    expect(titles()).toHaveLength(2);
  });

  it("a field-only refusal points to the fields; a success toasts nothing here", () => {
    mount(ok(null));
    mount(fail("VALIDATION_FAILED", { fields: { cpf: ["Informe um CPF válido."] } }));
    expect(titles()).toEqual(["Confira os campos destacados."]);
  });

  it("D177: a conflict on a field points to the field, with no card; a conflict with _form keeps its card", () => {
    const render = (state: FormState) => {
      const host = document.createElement("div");
      const root = createRoot(host);
      act(() => root.render(<FormError state={state} title="Não foi possível salvar" />));
      const alert = host.querySelector("[role=alert]");
      act(() => root.unmount());
      return alert;
    };
    expect(render(fail("CONFLICT", { message: "Este identificador já existe.", fields: { slug: ["Este identificador já existe."] } }))).toBeNull();
    expect(titles()).toEqual(["Confira os campos destacados."]);
    expect(render(fail("CONFLICT", { message: "Em uso.", fields: { slug: ["Em uso."], _form: ["Em uso."] } }))).not.toBeNull();
    expect(render(fail("CONFLICT", { message: "Em uso." }))).not.toBeNull();
  });
});
