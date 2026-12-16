import { describe, expect, it } from "vitest";
import { acceptanceReturnPath, acceptanceUrl } from "@/shared/kernel/acceptance-path";

describe("acceptanceReturnPath", () => {
  it("keeps a same-origin path with its query", () => {
    expect(acceptanceReturnPath("/instituicao/membros?pagina=2")).toBe("/instituicao/membros?pagina=2");
  });
  it("refuses open redirects, absolute URLs and control characters", () => {
    for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "escola", "/a\nb", "", null, undefined]) {
      expect(acceptanceReturnPath(bad)).toBeNull();
    }
  });
  it("refuses the acceptance screen itself", () => {
    expect(acceptanceReturnPath("/aceite")).toBeNull();
    expect(acceptanceReturnPath("/aceite?next=/instituicao")).toBeNull();
    expect(acceptanceReturnPath("/aceites")).toBe("/aceites");
  });
});

describe("acceptanceUrl", () => {
  it("encodes the page the person asked for", () => {
    expect(acceptanceUrl("/instituicao/membros?x=1")).toBe("/aceite?next=%2Finstituicao%2Fmembros%3Fx%3D1");
  });
  it("falls back to the bare screen", () => {
    expect(acceptanceUrl(null)).toBe("/aceite");
    expect(acceptanceUrl("/aceite")).toBe("/aceite");
  });
});
