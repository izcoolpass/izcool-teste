import { describe, expect, it, vi } from "vitest";
import { removeSiteImage, saveSiteContent, siteAssetFile, STALE_MESSAGE, uploadSiteImage } from "@/modules/site/application/site-content";
import type { HeroOutput, ShareOutput, SiteActor, SiteDeps } from "@/modules/site/application/site-ports";
import { DEFAULT_COPY, DEFAULT_SITE, SITE_KEYS, diffContent, fieldMeta, heroImageOf, resolveSite } from "@/modules/site/domain/content";

const ADMIN: SiteActor = { accountId: "11111111-1111-4111-8111-111111111111", requestIp: null, isSuperAdmin: true };
const OTHER: SiteActor = { ...ADMIN, isSuperAdmin: false };
const ID = "66666666-6666-4666-8666-666666666666";
const OLD_FILE = "hero-home-55555555-5555-4555-8555-555555555555.webp";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);

function deps(hero: HeroOutput = { webp: new Uint8Array([1]) }, share: ShareOutput = { jpeg: new Uint8Array([2]) }) {
  return {
    store: {
      read: vi.fn(async () => ({ content: {}, images: {}, revision: 3, updatedAt: null })),
      saveContent: vi.fn(async (): Promise<Awaited<ReturnType<SiteDeps["store"]["saveContent"]>>> => ({ kind: "ok", revision: 4, changed: 1 })),
      setImage: vi.fn(async (_a: SiteActor, _k: string, _i: unknown, upload: () => Promise<void>) => {
        await upload();
        return { kind: "ok" as const, previous: { file: OLD_FILE, alt: "antes" } };
      }),
    },
    files: { put: vi.fn(async () => undefined), remove: vi.fn(async () => undefined), read: vi.fn(async (): Promise<Uint8Array | null> => new Uint8Array([7])) },
    images: { hero: vi.fn(async () => hero), share: vi.fn(async () => share) },
    newId: () => ID,
  } satisfies SiteDeps;
}

const code = (r: { success: boolean; error?: { code: string } }) => (r.success ? "ok" : r.error?.code);
const fields = (r: { success: boolean; error?: { fields?: Record<string, string[]> } }) => (r.success ? {} : (r.error?.fields ?? {}));

describe("site content domain (D130)", () => {
  it("an empty document renders exactly the defaults", () => {
    expect(resolveSite({}, {}).copy).toEqual(DEFAULT_COPY);
    expect(DEFAULT_SITE.images).toEqual({});
  });

  it("keeps the hard-coded copy as the default of every editable key", () => {
    expect(DEFAULT_COPY["home.title"]).toBe("A carteirinha que\nabre {portas}\nno bairro.");
    expect(DEFAULT_COPY["footer.tagline"]).toBe("A carteirinha que abre portas no bairro.");
    expect(DEFAULT_COPY["contact.email"]).toBe("contato@izcool.com.br");
    expect(DEFAULT_COPY["contact.whatsapp"]).toBe("");
    expect(SITE_KEYS).toHaveLength(4 * 6 + 3);
  });

  it("an override wins, a blank or unknown one does not, and a malformed image is dropped", () => {
    const site = resolveSite({ "home.eyebrow": "novo selo", "home.title": "  ", "x.y": "z" }, { home: { file: `hero-home-${ID}.webp`, alt: "Foto" }, og: { file: "../../etc/passwd", alt: null }, lojas: "x" });
    expect(site.copy["home.eyebrow"]).toBe("novo selo");
    expect(site.copy["home.title"]).toBe(DEFAULT_COPY["home.title"]);
    expect(Object.keys(site.images)).toEqual(["home"]);
    expect(heroImageOf(site, "home")).toEqual({ src: `/api/site-assets/hero-home-${ID}.webp`, alt: "Foto" });
    expect(heroImageOf(site, "lojas")).toBeUndefined();
  });

  it("diffs only the keys that changed", () => {
    expect(diffContent({ "home.title": "a", "home.eyebrow": "b" }, { "home.title": "a", "home.eyebrow": "c", "footer.tagline": "d" })).toEqual({
      before: { "home.eyebrow": "b" },
      after: { "home.eyebrow": "c", "footer.tagline": "d" },
    });
  });

  it("titles may break lines; other fields are one line", () => {
    expect(fieldMeta("home.title").kind).toBe("title");
    expect(fieldMeta("home.ctaLabel").kind).toBe("line");
  });
});

describe("saveSiteContent", () => {
  it("passes the revision and a patch where blank and default values become null", async () => {
    const d = deps();
    const values = { "home.eyebrow": "  novo selo ", "home.ctaLabel": "", "home.title": DEFAULT_COPY["home.title"] };
    expect(await saveSiteContent(d, ADMIN, { revision: "3", values })).toEqual({ success: true, data: { revision: 4, changed: 1 } });
    expect(d.store.saveContent).toHaveBeenCalledWith(ADMIN, 3, { "home.eyebrow": "novo selo", "home.ctaLabel": null, "home.title": null });
  });

  it("answers CONFLICT with the reload message when the revision changed", async () => {
    const d = deps();
    d.store.saveContent.mockResolvedValueOnce({ kind: "stale" });
    const result = await saveSiteContent(d, ADMIN, { revision: 2, values: { "home.eyebrow": "x" } });
    expect(code(result)).toBe("CONFLICT");
    expect(!result.success && result.error.message).toBe(STALE_MESSAGE);
    expect(STALE_MESSAGE).toBe("Outra pessoa salvou antes de você. Recarregue a página.");
  });

  it("refuses anyone who is not a super admin, before reading the form", async () => {
    const d = deps();
    expect(code(await saveSiteContent(d, OTHER, { revision: 0, values: {} }))).toBe("FORBIDDEN");
    expect(d.store.saveContent).not.toHaveBeenCalled();
  });

  it("plain text only: markup, control characters, long text and stray line breaks are refused", async () => {
    const d = deps();
    const save = (values: Record<string, string>) => saveSiteContent(d, ADMIN, { revision: 0, values });
    expect(fields(await save({ "home.subtitle": "<b>oi</b>" }))["values.home.subtitle"]).toBeDefined();
    expect(fields(await save({ "home.eyebrow": "a\u0007b" }))["values.home.eyebrow"]).toBeDefined();
    expect(fields(await save({ "home.eyebrow": "x".repeat(61) }))["values.home.eyebrow"]).toBeDefined();
    expect(fields(await save({ "home.eyebrow": "duas\nlinhas" }))["values.home.eyebrow"]).toBeDefined();
    expect(code(await save({ "home.title": "duas\nlinhas {com destaque}" }))).toBe("ok");
    expect(code(await save({ "nope.key": "x" }))).toBe("VALIDATION_FAILED");
    expect(d.store.saveContent).toHaveBeenCalledTimes(1);
  });

  it("validates the e-mail and stores the WhatsApp as E.164", async () => {
    const d = deps();
    const save = (values: Record<string, string>) => saveSiteContent(d, ADMIN, { revision: 0, values });
    expect(fields(await save({ "contact.email": "sem-arroba" }))["values.contact.email"]).toBeDefined();
    expect(fields(await save({ "contact.whatsapp": "123" }))["values.contact.whatsapp"]).toBeDefined();
    await save({ "contact.email": " Contato@Escola.com ", "contact.whatsapp": "(15) 99876-5432" });
    expect(d.store.saveContent).toHaveBeenLastCalledWith(ADMIN, 0, { "contact.email": "contato@escola.com", "contact.whatsapp": "+5515998765432" });
    await save({ "contact.whatsapp": "" });
    expect(d.store.saveContent).toHaveBeenLastCalledWith(ADMIN, 0, { "contact.whatsapp": null });
  });
});

describe("uploadSiteImage", () => {
  it("a hero image needs the alt text, is re-encoded and replaces the previous file after the commit", async () => {
    const d = deps();
    expect(code(await uploadSiteImage(d, ADMIN, { key: "home", alt: " " }, PNG))).toBe("VALIDATION_FAILED");
    const result = await uploadSiteImage(d, ADMIN, { key: "home", alt: "Alunos na porta da escola" }, PNG);
    expect(result).toEqual({ success: true, data: { file: `hero-home-${ID}.webp` } });
    expect(d.store.setImage).toHaveBeenCalledWith(ADMIN, "home", { file: `hero-home-${ID}.webp`, alt: "Alunos na porta da escola" }, expect.any(Function));
    expect(d.files.put).toHaveBeenCalledWith(`hero-home-${ID}.webp`, new Uint8Array([1]), "image/webp");
    expect(d.files.remove).toHaveBeenCalledWith(OLD_FILE);
  });

  it("the share image becomes a JPEG and needs no alt text", async () => {
    const d = deps();
    const result = await uploadSiteImage(d, ADMIN, { key: "og", alt: "" }, PNG);
    expect(result).toEqual({ success: true, data: { file: `og-${ID}.jpg` } });
    expect(d.files.put).toHaveBeenCalledWith(`og-${ID}.jpg`, new Uint8Array([2]), "image/jpeg");
  });

  it("refuses non-super-admin, an unknown key, big files, wrong bytes and unreadable or small images", async () => {
    const d = deps();
    const send = (actor: SiteActor, key: string, bytes: Uint8Array) => uploadSiteImage(d, actor, { key, alt: "x" }, bytes);
    expect(code(await send(OTHER, "home", PNG))).toBe("FORBIDDEN");
    expect(code(await send(ADMIN, "footer", PNG))).toBe("VALIDATION_FAILED");
    expect(JSON.stringify(await send(ADMIN, "home", new Uint8Array(4 * 1024 * 1024 + 1)))).toMatch(/4 MB/);
    expect(JSON.stringify(await send(ADMIN, "home", new Uint8Array([1, 2, 3, 4])))).toMatch(/PNG, JPG ou WebP/);
    expect(JSON.stringify(await uploadSiteImage(deps("unreadable"), ADMIN, { key: "home", alt: "x" }, PNG))).toMatch(/abrir/);
    expect(JSON.stringify(await uploadSiteImage(deps("too_small"), ADMIN, { key: "home", alt: "x" }, PNG))).toMatch(/800/);
    expect(JSON.stringify(await uploadSiteImage(deps(undefined, "too_small"), ADMIN, { key: "og", alt: "" }, PNG))).toMatch(/1200/);
  });

  it("removes the new file when the row cannot be saved", async () => {
    const d = deps();
    d.store.setImage.mockRejectedValueOnce(new Error("db down"));
    await expect(uploadSiteImage(d, ADMIN, { key: "home", alt: "x" }, PNG)).rejects.toThrow("db down");
    expect(d.files.remove).toHaveBeenCalledWith(`hero-home-${ID}.webp`);
  });
});

describe("removeSiteImage and siteAssetFile", () => {
  it("clears the reference and deletes the object after the commit", async () => {
    const d = deps();
    expect(code(await removeSiteImage(d, ADMIN, "home"))).toBe("ok");
    expect(d.store.setImage).toHaveBeenCalledWith(ADMIN, "home", null, expect.any(Function));
    expect(d.files.remove).toHaveBeenCalledWith(OLD_FILE);
    expect(code(await removeSiteImage(d, OTHER, "home"))).toBe("FORBIDDEN");
    expect(code(await removeSiteImage(d, ADMIN, "nope"))).toBe("VALIDATION_FAILED");
  });

  it("serves only file names the server writes", async () => {
    const d = deps();
    expect(await siteAssetFile(d, { file: `og-${ID}.jpg` })).toMatchObject({ success: true, data: { contentType: "image/jpeg" } });
    expect(await siteAssetFile(d, { file: OLD_FILE })).toMatchObject({ data: { contentType: "image/webp" } });
    for (const file of ["../secret.webp", "brand/app/x.png", "hero-casa-x.webp", `og-${ID}.png`]) expect(code(await siteAssetFile(d, { file })), file).toBe("NOT_FOUND");
    d.files.read.mockResolvedValueOnce(null);
    expect(code(await siteAssetFile(d, { file: OLD_FILE }))).toBe("NOT_FOUND");
  });
});
