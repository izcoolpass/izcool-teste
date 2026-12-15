import { describe, expect, it } from "vitest";
import { formatActivationCode, parseActivationCode } from "@/shared/domain/activation-code";
import { formatCpf, isValidCpf, maskCpf, parseCpf } from "@/shared/domain/cpf";
import { CODE_ALPHABET, classifyCounterInput, parseMemberCode, randomCode } from "@/shared/domain/member-code";
import { centsToDecimalString, decimalStringToCents, formatBrl, parseBrl } from "@/shared/domain/money";
import { formatBrPhone, parseBrPhone, whatsappLink } from "@/shared/domain/phone";
import { singleLineText, stripInvisible } from "@/shared/domain/text";

describe("CPF", () => {
  it.each(["529.982.247-25", "52998224725", "111.444.777-35"])("accepts valid %s", (cpf) => {
    expect(isValidCpf(cpf)).toBe(true);
  });
  it.each(["529.982.247-24", "11111111111", "00000000000", "1234567890", "abc"])("rejects %s", (cpf) => {
    expect(isValidCpf(cpf)).toBe(false);
  });
  it("normalizes, formats and masks", () => {
    expect(parseCpf("529.982.247-25")).toBe("52998224725");
    expect(formatCpf("52998224725")).toBe("529.982.247-25");
    expect(maskCpf("52998224725")).toBe("***.982.247-**");
    expect(maskCpf("x")).toBe("***.***.***-**");
  });
});

describe("member code", () => {
  it("has the 31-char unambiguous alphabet", () => {
    expect(CODE_ALPHABET).toHaveLength(31);
    expect(CODE_ALPHABET).not.toMatch(/[01ILO]/);
  });
  it.each(["KNN-7F4K2", "knn-7f4k2", "KNN7F4K2", " knn 7f4k2 "])("parses %j", (input) => {
    expect(parseMemberCode(input)).toBe("KNN-7F4K2");
  });
  it.each(["KNN-7F4K", "K-7F4K2", "KNN-7F4K0", "KNN-7FIK2", "TOOLONGP-7F4K2"])("rejects %j", (input) => {
    expect(parseMemberCode(input)).toBeNull();
  });
  it("classifies counter input", () => {
    expect(classifyCounterInput("529.982.247-25")).toEqual({ kind: "cpf", value: "52998224725" });
    expect(classifyCounterInput("52998224725")).toEqual({ kind: "cpf", value: "52998224725" });
    expect(classifyCounterInput("knn7f4k2")).toEqual({ kind: "member_code", value: "KNN-7F4K2" });
    expect(classifyCounterInput("123")).toBeNull();
  });
  it("generates codes only from the alphabet", () => {
    let i = 0;
    const code = randomCode(64, (max) => i++ % max);
    expect(code).toMatch(new RegExp(`^[${CODE_ALPHABET}]{64}$`));
  });
});

describe("activation code", () => {
  it("normalizes and formats", () => {
    expect(parseActivationCode("abcd-efgh")).toBe("ABCDEFGH");
    expect(formatActivationCode("ABCDEFGH")).toBe("ABCD-EFGH");
    expect(parseActivationCode("ABCD-EFG0")).toBeNull();
    expect(parseActivationCode("ABC")).toBeNull();
  });
});

describe("money", () => {
  it.each([
    ["R$ 1.234,56", 123456],
    ["1234,5", 123450],
    ["12", 1200],
    ["1.234", 123400],
    ["0,99", 99],
  ])("parses %j", (input, expected) => {
    expect(parseBrl(input)).toBe(expected);
  });
  it.each(["-5", "1,234", "12,345", "abc", "1.23"])("rejects %j", (input) => {
    expect(parseBrl(input)).toBeNull();
  });
  it("formats and converts at the DB boundary", () => {
    expect(formatBrl(123456).replace(/\s/g, " ")).toBe("R$ 1.234,56");
    expect(centsToDecimalString(123456)).toBe("1234.56");
    expect(centsToDecimalString(5)).toBe("0.05");
    expect(decimalStringToCents("1234.56")).toBe(123456);
    expect(decimalStringToCents("-0.5")).toBe(-50);
  });
});

describe("phone", () => {
  it("normalizes to E.164 and formats", () => {
    expect(parseBrPhone("(11) 91234-5678")).toBe("+5511912345678");
    expect(parseBrPhone("+55 11 3456-7890")).toBe("+551134567890");
    expect(parseBrPhone("(11) 81234-5678")).toBeNull();
    expect(parseBrPhone("123")).toBeNull();
    expect(formatBrPhone("+5511912345678")).toBe("(11) 91234-5678");
    expect(whatsappLink("+5511912345678", "Olá, escola")).toBe("https://wa.me/5511912345678?text=Ol%C3%A1%2C%20escola");
  });
});

describe("free text (INPUT-6)", () => {
  it("strips control and format characters: bidi overrides, zero-width, soft hyphen, BOM, NUL", () => {
    expect(stripInvisible("a\u202eb\u2066c\u200bd\u200de\u00adf\ufeffg\u0000h\u0085i")).toBe("abcdefghi");
    expect(stripInvisible("José da Silva — Ñandú")).toBe("José da Silva — Ñandú");
    expect(stripInvisible("linha 1\r\nlinha 2\t")).toBe("linha 1\nlinha 2");
  });

  it("keeps one clean line: breaks and tabs become spaces, spaces collapse", () => {
    expect(singleLineText("  Maria\t\tda\r\nSilva\u00a0 ")).toBe("Maria da Silva");
    expect(singleLineText("Maria \u200b Souza")).toBe("Maria Souza");
    expect(singleLineText("\u202e")).toBe("");
  });
});
