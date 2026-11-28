import { describe, expect, it } from "vitest";
import {
  ACCESS_CODE_LENGTH, CODE_ALPHABET, DEVICE_TTL_MS, deviceExpired, deviceLabel, formatAccessCode, isLinkCode, LINK_CODE_LENGTH, newAccessCode, newLinkCode, normaliseAccessCode,
} from "@/shared/domain/counter-access";

/** A fixed "random" sequence: walks the alphabet so every symbol shows up. */
const sequence = (start = 0) => {
  let i = start;
  return (max: number) => i++ % max;
};

describe("the codes of the counter link (D139)", () => {
  it("the alphabet has 32 symbols (5 bits each) and none of the look-alikes 0, o, 1, l", () => {
    expect(CODE_ALPHABET).toHaveLength(32);
    expect(new Set(CODE_ALPHABET).size).toBe(32);
    for (const c of "01ol") expect(CODE_ALPHABET).not.toContain(c);
    expect(CODE_ALPHABET).toMatch(/^[a-z2-9]+$/);
  });

  it("the link has 10 symbols and the personal code 8, all drawn from the alphabet", () => {
    const link = newLinkCode(sequence());
    const code = newAccessCode(sequence(11));
    expect(link).toHaveLength(LINK_CODE_LENGTH);
    expect(code).toHaveLength(ACCESS_CODE_LENGTH);
    expect([...link, ...code].every((c) => CODE_ALPHABET.includes(c))).toBe(true);
  });

  it("asks the generator for an integer below the alphabet size every time (no modulo bias is added here)", () => {
    const asked: number[] = [];
    newLinkCode((max) => {
      asked.push(max);
      return 0;
    });
    expect(asked).toEqual(Array(LINK_CODE_LENGTH).fill(32));
  });

  it("the link code in a URL is exactly 10 lowercase symbols of the alphabet", () => {
    expect(isLinkCode("k7m29qxa4b")).toBe(true);
    for (const bad of ["", "k7m29qxa4", "k7m29qxa4bc", "K7M29QXA4B", "k7m29qxa40", "k7m29qxal4", "k7m29qxa4-", "../../etc"]) expect(isLinkCode(bad), bad).toBe(false);
  });
});

describe("the attendant's personal code", () => {
  it("is shown as XXXX-XXXX", () => {
    expect(formatAccessCode("k7m29qxa")).toBe("K7M2-9QXA");
  });

  it("accepts any case, with or without the dash or spaces", () => {
    for (const typed of ["K7M2-9QXA", "k7m2-9qxa", "k7m29qxa", " K7M2 9QXA ", "k7m2 - 9qxa"]) expect(normaliseAccessCode(typed), typed).toBe("k7m29qxa");
  });

  it("refuses what cannot be a code, so a typo never counts as a guess", () => {
    for (const bad of ["", "K7M2-9QX", "K7M2-9QXAB", "K7M2-9QX0", "K7M2-9QXL", "K7M2-9QX!", "K7M2_9QXA"]) expect(normaliseAccessCode(bad), bad).toBeNull();
  });
});

describe("the device (30 days after the last use)", () => {
  it("expires after exactly 30 days without use", () => {
    const t0 = 1_900_000_000_000;
    expect(deviceExpired(t0, t0 + DEVICE_TTL_MS)).toBe(false);
    expect(deviceExpired(t0, t0 + DEVICE_TTL_MS + 1)).toBe(true);
    expect(DEVICE_TTL_MS).toBe(30 * 24 * 60 * 60 * 1000);
  });

  it("is labelled by browser and system only, never the raw user agent", () => {
    expect(deviceLabel("Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36")).toBe("Chrome · Android");
    expect(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1")).toBe("Safari · iOS");
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0")).toBe("Edge · Windows");
    expect(deviceLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7; rv:132.0) Gecko/20100101 Firefox/132.0")).toBe("Firefox · macOS");
    expect(deviceLabel(null)).toBe("Navegador");
    expect(deviceLabel("x".repeat(500)).length).toBeLessThanOrEqual(80);
  });
});
