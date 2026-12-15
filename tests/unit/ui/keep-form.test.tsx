import { act, useActionState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PinPad } from "@/modules/counter/ui/pin-pad";
import { fail } from "@/shared/kernel/result";
import type { FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("keepFormSubmit", () => {
  it("a refused submit runs the action once and keeps what the person typed", async () => {
    const action = vi.fn(async (_: FormState, _data: FormData): Promise<FormState> => fail("CONFLICT", { message: "Repetido." }));
    function Sample() {
      const [state, submit] = useActionState(action, null);
      return (
        <form action={submit} onSubmit={keepFormSubmit(submit)}>
          <input name="fullName" />
          {state && !state.success ? <p role="alert">{state.error.message}</p> : null}
        </form>
      );
    }
    act(() => root.render(<Sample />));
    const input = host.querySelector("input")!;
    input.value = "Ana Souza";
    await act(async () => host.querySelector("form")!.requestSubmit());
    expect(host.querySelector("[role=alert]")?.textContent).toBe("Repetido.");
    expect(input.value).toBe("Ana Souza");
    expect(action).toHaveBeenCalledTimes(1);
    expect(action.mock.calls[0]![1].get("fullName")).toBe("Ana Souza");
  });
});

describe("PinPad (D162)", () => {
  const type = async (keys: string) => {
    for (const key of keys) await act(async () => void window.dispatchEvent(new KeyboardEvent("keydown", { key })));
  };

  it("takes the PIN from the physical keyboard, and only the 5th wrong one sends the person to the store owner", async () => {
    const action = vi.fn(async (_: FormState, _data: FormData): Promise<FormState> => fail("FORBIDDEN", { message: "PIN incorreto.", fields: { pin: ["PIN incorreto."] } }));
    await act(async () => root.render(<PinPad action={action} />));
    for (let i = 0; i < 4; i += 1) await type("1234");
    expect(action).toHaveBeenCalledTimes(4);
    expect(action.mock.calls[0]![1].get("pin")).toBe("1234");
    expect(host.textContent).not.toContain("responsável da loja pode trocar");
    await type("1234");
    expect(host.textContent).toContain("O responsável da loja pode trocar o seu PIN");
  });
});
