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
});
