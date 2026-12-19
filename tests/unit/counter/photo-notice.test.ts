import { describe, expect, it } from "vitest";
import { missingPhotoText } from "@/modules/counter/domain/messages";
import { photoNoticeCopy, photoNoticeTargets } from "@/modules/counter/domain/photo-notice";

const card = (memberId: string, problems: string[], missingPhoto: "never_sent" | "pending" | "rejected" | null) => ({ memberId, problems: problems as never[], missingPhoto });

describe("missingPhotoText (D178)", () => {
  it("says why in each state, with the org word", () => {
    expect(missingPhotoText("never_sent", "escola")).toMatchObject({ title: "Foto ainda não enviada", hint: "Não conceder o desconto." });
    expect(missingPhotoText("pending", "empresa").say).toBe("Sua foto já foi enviada e está esperando a empresa aprovar. Assim que ela aprovar, o desconto vale.");
    expect(missingPhotoText("pending", "escola").next).toBe("A pessoa não precisa enviar de novo. Quem aprova é a escola.");
    expect(missingPhotoText("rejected", "empresa").title).toBe("A empresa pediu outra foto");
    expect(missingPhotoText("rejected", "escola").say).toBe("A escola pediu uma foto nova. O motivo está no app, em Foto.");
    expect(missingPhotoText("never_sent", "empresa").next).toBe("A pessoa abre o app, entra em Foto e envia. O desconto vale depois que a empresa aprovar.");
  });
});

describe("photoNoticeTargets (D178)", () => {
  it("picks the cards whose only problem is the photo", () => {
    expect(photoNoticeTargets([card("a", ["foto_pendente"], "pending")])).toEqual(["a"]);
    expect(photoNoticeTargets([card("a", ["foto_pendente", "aluno_suspenso"], "pending")])).toEqual([]);
    expect(photoNoticeTargets([card("a", ["aluno_suspenso"], null)])).toEqual([]);
  });
  it("sends nothing when another card of the lookup is free of problems", () => {
    expect(photoNoticeTargets([card("a", ["foto_pendente"], "never_sent"), card("b", [], null)])).toEqual([]);
    expect(photoNoticeTargets([card("a", ["foto_pendente"], "never_sent"), card("b", ["foto_pendente"], "rejected")])).toEqual(["a", "b"]);
  });
});

describe("photoNoticeCopy", () => {
  it("never names the store or a person", () => {
    for (const s of ["never_sent", "pending", "rejected"] as const) {
      const c = photoNoticeCopy(s, "escola");
      expect(`${c.person.title}${c.person.body}${c.school.title}${c.school.body}`).not.toMatch(/Ana|loja [A-Z]/);
    }
    expect(photoNoticeCopy("pending", "empresa").person.body).toContain("aprovação da empresa");
  });
});
