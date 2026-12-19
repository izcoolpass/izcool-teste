import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PhotoUploader } from "@/modules/membership/ui/photo-uploader";
import { fail, ok } from "@/shared/kernel/result";
import { toastStore } from "@/shared/ui/toast-store";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/modules/membership/ui/photo-shrink", () => ({ shrinkPhoto: async (f: File) => f }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const NOW = Date.parse("2026-12-17T12:00:00Z");
const draft = (minutes = 10) => ({ id: "d1", url: "/api/fotos/d1", expiresAt: new Date(NOW + minutes * 60_000).toISOString() });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(NOW);
  refresh.mockClear();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  toastStore.clear();
  vi.useRealTimers();
});

const noop = vi.fn(async () => null);
const render = (props: Partial<Parameters<typeof PhotoUploader>[0]> = {}) =>
  act(() => root.render(<PhotoUploader upload={noop} submit={noop} cancel={noop} draft={draft()} hasPhoto={false} {...props} />));
const button = (label: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === label);

describe("PhotoUploader (D177)", () => {
  it("says until when the preview lasts and that it is deleted if not sent", () => {
    render();
    expect(host.textContent).toMatch(/A prévia vale até \d{2}:\d{2} e é apagada se você não enviar\./);
  });

  it("a refused upload shows the real reason as a spoken toast and no card", async () => {
    const upload = vi.fn(async () => fail("VALIDATION_FAILED", { message: "Foto pequena demais.", fields: { photo: ["Foto pequena demais."] } }));
    render({ upload, draft: null });
    const input = host.querySelector<HTMLInputElement>("input[type=file]")!;
    Object.defineProperty(input, "files", { value: [new File(["x"], "a.jpg", { type: "image/jpeg" })] });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
    expect(toastStore.getSnapshot()[0]).toMatchObject({ tone: "error", title: "Não foi possível usar esta foto", description: "Foto pequena demais." });
    expect(toastStore.getSnapshot()[0]!.silent).toBeUndefined();
    expect(host.querySelector("[role=alert]")).toBeNull();
  });

  it("Cancelar discards the draft and says the current photo stays when there is one", async () => {
    const cancel = vi.fn(async () => ok(null));
    render({ cancel, hasPhoto: true });
    await act(async () => button("Cancelar")!.click());
    expect(cancel).toHaveBeenCalledOnce();
    expect(toastStore.getSnapshot()[0]).toMatchObject({ tone: "success", title: "Foto cancelada.", description: "Sua foto atual continua valendo." });
  });

  it("Cancelar without a current photo has no description, and is absent without a draft", async () => {
    render({ cancel: vi.fn(async () => ok(null)) });
    await act(async () => button("Cancelar")!.click());
    expect(toastStore.getSnapshot()[0]).toMatchObject({ title: "Foto cancelada." });
    expect(toastStore.getSnapshot()[0]!.description).toBeUndefined();
    render({ draft: null });
    expect(button("Cancelar")).toBeUndefined();
  });

  it("when the time comes with the page open, refreshes and says the preview expired", () => {
    render({ draft: draft(10) });
    act(() => void vi.advanceTimersByTime(9 * 60_000));
    expect(refresh).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(60_000));
    expect(refresh).toHaveBeenCalledOnce();
    expect(toastStore.getSnapshot()[0]).toMatchObject({ tone: "info", title: "A prévia venceu. Escolha a foto de novo." });
  });

  it("does not run the expiry once the draft is gone", () => {
    render({ draft: draft(10) });
    render({ draft: null });
    act(() => void vi.advanceTimersByTime(11 * 60_000));
    expect(refresh).not.toHaveBeenCalled();
  });
});
