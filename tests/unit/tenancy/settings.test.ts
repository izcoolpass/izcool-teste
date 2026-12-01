import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import type { RateCheck } from "@/modules/security";
import { logoFile, removeSchoolLogo, updateSchoolSettings, uploadSchoolLogo } from "@/modules/tenancy/application/settings";
import type { SettingsDeps } from "@/modules/tenancy/application/settings-ports";
import { BRAND_PRESETS, brandContrast, logoPath, logoUrl, schoolSettingsInput } from "@/modules/tenancy/domain/settings";
import { toLogoWebp } from "@/shared/infrastructure/image/logo";

const SCHOOL = "22222222-2222-4222-8222-222222222222";
const FILE_ID = "66666666-6666-4666-8666-666666666666";
const OLD = `${SCHOOL}/55555555-5555-4555-8555-555555555555.webp`;
const COORDINATOR = { accountId: "11111111-1111-4111-8111-111111111111", requestIp: null, schoolId: SCHOOL, isCoordinator: true };
const OFFICE = { ...COORDINATOR, isCoordinator: false };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const SETTINGS = { brandColor: "#0b3d91", valueCaptureMode: "real", whatsapp: "(15) 99876-5432", weeklyPushCap: "2" };

function deps(exhausted = false) {
  const d = {
    settings: {
      update: vi.fn(async () => "ok" as const),
      setLogo: vi.fn(async (_a: unknown, _p: string | null, upload: () => Promise<void>) => {
        await upload();
        return { previous: OLD };
      }),
      isCurrentLogo: vi.fn(async () => true),
    },
    logoFiles: { put: vi.fn(async () => undefined), remove: vi.fn(async () => undefined), read: vi.fn(async (): Promise<Uint8Array<ArrayBuffer> | null> => new Uint8Array([1])) },
    images: { logo: vi.fn(async (): Promise<Awaited<ReturnType<SettingsDeps["images"]["logo"]>>> => ({ webp: new Uint8Array([9]) })) },
    limiter: { hit: vi.fn(async (_c: readonly RateCheck[]) => ({ allowed: !exhausted, retryAfterSeconds: 120 })) },
    events: { record: vi.fn(async () => undefined) },
    newId: () => FILE_ID,
  } satisfies SettingsDeps;
  return d;
}

const code = (r: { success: boolean; error?: { code: string } }) => (r.success ? "ok" : r.error?.code);

describe("school settings domain (D91)", () => {
  it("every ready-made color reaches 3:1 on white", () => {
    for (const p of BRAND_PRESETS) expect(brandContrast(p.hex)).toBeGreaterThanOrEqual(3);
  });

  it("accepts a dark color (normalized), an optional WhatsApp and one of the two modes", () => {
    expect(schoolSettingsInput.parse(SETTINGS)).toEqual({ brandColor: "#0B3D91", valueCaptureMode: "real", whatsapp: "+5515998765432", weeklyPushCap: 2 });
    expect(schoolSettingsInput.parse({ ...SETTINGS, whatsapp: " " }).whatsapp).toBeNull();
    expect(schoolSettingsInput.parse({ ...SETTINGS, weeklyPushCap: "0" }).weeklyPushCap).toBe(0);
    expect(schoolSettingsInput.parse({ ...SETTINGS, weeklyPushCap: "7" }).weeklyPushCap).toBe(7);
    // D155: blank (a disabled field while the platform locks the cap) keeps the current value.
    expect(schoolSettingsInput.parse({ ...SETTINGS, weeklyPushCap: "" }).weeklyPushCap).toBeUndefined();
  });

  it("refuses a light color, a malformed one, a bad phone and an unknown mode", () => {
    const fields = (raw: object) => Object.keys(schoolSettingsInput.safeParse(raw).error?.flatten().fieldErrors ?? {});
    expect(fields({ ...SETTINGS, brandColor: "#FFD60A" })).toEqual(["brandColor"]);
    expect(fields({ ...SETTINGS, brandColor: "blue" })).toEqual(["brandColor"]);
    expect(fields({ ...SETTINGS, whatsapp: "1234" })).toEqual(["whatsapp"]);
    expect(fields({ ...SETTINGS, valueCaptureMode: "partner_choice" })).toEqual(["valueCaptureMode"]);
    for (const bad of ["8", "-1", "1.5", "dois"]) expect(fields({ ...SETTINGS, weeklyPushCap: bad })).toEqual(["weeklyPushCap"]);
    expect(brandContrast("nope")).toBeNull();
  });

  it("keeps logos in the school folder, behind the app's own route", () => {
    expect(logoPath(SCHOOL, FILE_ID)).toBe(`${SCHOOL}/${FILE_ID}.webp`);
    expect(logoUrl(logoPath(SCHOOL, FILE_ID))).toBe(`/api/logos/${SCHOOL}/${FILE_ID}.webp`);
  });
});

describe("updating settings", () => {
  it("only the coordination of the active school edits", async () => {
    const d = deps();
    expect(code(await updateSchoolSettings(d, OFFICE, SETTINGS))).toBe("FORBIDDEN");
    expect(code(await updateSchoolSettings(d, { ...COORDINATOR, schoolId: null }, SETTINGS))).toBe("FORBIDDEN");
    expect(d.settings.update).not.toHaveBeenCalled();
    expect(code(await updateSchoolSettings(d, COORDINATOR, SETTINGS))).toBe("ok");
    expect(d.settings.update).toHaveBeenCalledWith({ ...COORDINATOR, schoolId: SCHOOL }, { brandColor: "#0B3D91", valueCaptureMode: "real", whatsapp: "+5515998765432", weeklyPushCap: 2 });
  });

  it("is rate limited and records it", async () => {
    const d = deps(true);
    expect(code(await updateSchoolSettings(d, COORDINATOR, SETTINGS))).toBe("RATE_LIMITED");
    expect(d.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "rate_limit.school_settings" }));
  });
});

describe("the logo", () => {
  it("checks the bytes before the pipeline and explains what to fix", async () => {
    const d = deps();
    const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>");
    for (const bytes of [new Uint8Array(), svg, new Uint8Array(2 * 1024 * 1024 + 1)]) expect(code(await uploadSchoolLogo(d, COORDINATOR, bytes))).toBe("VALIDATION_FAILED");
    expect(d.images.logo).not.toHaveBeenCalled();
    d.images.logo.mockResolvedValueOnce("too_small");
    expect(code(await uploadSchoolLogo(d, COORDINATOR, PNG))).toBe("VALIDATION_FAILED");
  });

  it("stores the re-encoded file, then deletes the previous one", async () => {
    const d = deps();
    expect(code(await uploadSchoolLogo(d, COORDINATOR, PNG))).toBe("ok");
    expect(d.logoFiles.put).toHaveBeenCalledWith(`${SCHOOL}/${FILE_ID}.webp`, new Uint8Array([9]));
    expect(d.logoFiles.remove).toHaveBeenCalledWith([OLD]);
  });

  it("removes the new file when the row could not be saved", async () => {
    const d = deps();
    d.settings.setLogo.mockRejectedValueOnce(new Error("db down"));
    await expect(uploadSchoolLogo(d, COORDINATOR, PNG)).rejects.toThrow("db down");
    expect(d.logoFiles.remove).toHaveBeenCalledWith([`${SCHOOL}/${FILE_ID}.webp`]);
  });

  it("removing goes back to the initial letter and deletes the file", async () => {
    const d = deps();
    expect(code(await removeSchoolLogo(d, COORDINATOR))).toBe("ok");
    expect(d.settings.setLogo).toHaveBeenCalledWith({ ...COORDINATOR, schoolId: SCHOOL }, null, expect.any(Function));
    expect(d.logoFiles.remove).toHaveBeenCalledWith([OLD]);
    expect(code(await removeSchoolLogo(d, OFFICE))).toBe("FORBIDDEN");
  });

  it("serves only the current logo of a readable school; anything else is NOT_FOUND", async () => {
    const d = deps();
    const viewer = { accountId: COORDINATOR.accountId, requestIp: null };
    expect(code(await logoFile(d, viewer, { schoolId: SCHOOL, file: `${FILE_ID}.webp` }))).toBe("ok");
    expect(code(await logoFile(d, viewer, { schoolId: SCHOOL, file: "../x.webp" }))).toBe("NOT_FOUND");
    d.settings.isCurrentLogo.mockResolvedValueOnce(false);
    expect(code(await logoFile(d, viewer, { schoolId: SCHOOL, file: `${FILE_ID}.webp` }))).toBe("NOT_FOUND");
    expect(code(await logoFile(deps(true), viewer, { schoolId: SCHOOL, file: `${FILE_ID}.webp` }))).toBe("RATE_LIMITED");
  });
});

describe("logo pipeline", () => {
  const spec = { size: 256, minSide: 64 };

  it("fits the whole logo in a transparent square, without metadata", async () => {
    const wide = await sharp({ create: { width: 600, height: 200, channels: 4, background: { r: 200, g: 16, b: 46, alpha: 1 } } })
      .withExif({ IFD0: { Copyright: "x" } })
      .png()
      .toBuffer();
    const out = await toLogoWebp(new Uint8Array(wide), spec);
    if (typeof out === "string") throw new Error(out);
    const meta = await sharp(out.webp).metadata();
    expect(meta).toMatchObject({ format: "webp", width: 256, height: 256, hasAlpha: true });
    expect(meta.exif).toBeUndefined();
    const corner = await sharp(out.webp).extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer();
    expect(corner[3]).toBe(0);
  });

  it("refuses tiny images and garbage", async () => {
    const tiny = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#000" } }).png().toBuffer();
    expect(await toLogoWebp(new Uint8Array(tiny), spec)).toBe("too_small");
    expect(await toLogoWebp(PNG, spec)).toBe("unreadable");
  });

  it("refuses sources above 4 megapixels (INPUT-3)", async () => {
    const huge = await sharp({ create: { width: 2001, height: 2000, channels: 3, background: "#000" } }).png().toBuffer();
    expect(await toLogoWebp(new Uint8Array(huge), spec)).toBe("unreadable");
  });
});

describe("demo mode (D121)", () => {
  it("refuses a logo before the pipeline runs", async () => {
    const d = { ...deps(), demo: true };
    const r = await uploadSchoolLogo(d, COORDINATOR, PNG);
    expect(r).toMatchObject({ success: false, error: { message: "Na demonstração, o envio de fotos e logos está desligado." } });
    expect(d.images.logo).not.toHaveBeenCalled();
    expect(d.settings.setLogo).not.toHaveBeenCalled();
  });
});
