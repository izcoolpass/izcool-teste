import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PhotoUploader } from "@/modules/membership/ui/photo-uploader";
import { toastStore } from "@/shared/ui/toast-store";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const upload = vi.fn(async () => null);

beforeEach(() => {
  upload.mockClear();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  toastStore.clear();
  vi.restoreAllMocks();
});

function open(userAgent: string) {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
  act(() => root.render(<PhotoUploader upload={upload} submit={upload} cancel={upload} draft={null} hasPhoto={false} />));
  return {
    labels: [...host.querySelectorAll("button")].map((b) => b.textContent),
    inputs: [...host.querySelectorAll<HTMLInputElement>("input[type=file]")],
  };
}

describe("photo pickers (D170)", () => {
  it("Android: the camera, and a gallery input without the images-only filter", () => {
    const { labels, inputs } = open(ANDROID);
    expect(labels).toEqual(["Tirar foto", "Escolher da galeria"]);
    expect(inputs[0]!.getAttribute("capture")).toBe("user");
    expect(inputs[1]!.hasAttribute("capture")).toBe(false);
    expect(inputs[1]!.accept).toBe("");
  });

  it("iPhone: the camera, and a gallery input that asks for the accepted types", () => {
    const { labels, inputs } = open(IPHONE);
    expect(labels).toEqual(["Tirar foto", "Escolher da galeria"]);
    expect(inputs[1]!.accept).toBe("image/jpeg,image/png,image/webp");
  });

  it("computer: one file button", () => {
    const { labels, inputs } = open(WINDOWS);
    expect(labels).toEqual(["Escolher foto"]);
    expect(inputs[0]!.accept).toBe("image/jpeg,image/png,image/webp");
  });

  it("a file that is not a photo is refused before the upload", async () => {
    const { inputs } = open(ANDROID);
    Object.defineProperty(inputs[1]!, "files", { value: [new File(["x"], "video.mp4", { type: "video/mp4" })] });
    await act(async () => inputs[1]!.dispatchEvent(new Event("change", { bubbles: true })));
    // D177: a refusal is a toast only (spoken), never a card on the page.
    expect(toastStore.getSnapshot()[0]).toMatchObject({ tone: "error", title: "Não foi possível usar esta foto", description: expect.stringContaining("Este arquivo não é uma foto"), silent: undefined });
    expect(host.querySelector("[role=alert]")).toBeNull();
    expect(upload).not.toHaveBeenCalled();
  });
});
