import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import type { RateCheck } from "@/modules/security";
import type { MembershipDeps, PhotoStore } from "@/modules/membership/application/ports";
import { cancelPhotoDraft, photoFile, reviewPhoto, submitPhoto, uploadPhoto } from "@/modules/membership/application/photos";
import { cardState } from "@/modules/membership/domain/card";
import { PHOTO_BROWSER_CACHE_SECONDS, photoQueueQuery, photoReviewInput, photoUrl, sniffImageType } from "@/modules/membership/domain/photo";
import { toPortraitWebp } from "@/shared/infrastructure/image/portrait";

const SCHOOL = "22222222-2222-4222-8222-222222222222";
const MEMBER = "44444444-4444-4444-8444-444444444444";
const PHOTO = "77777777-7777-4777-8777-777777777777";
const FILE_ID = "66666666-6666-4666-8666-666666666666";
const STAFF = { accountId: "11111111-1111-4111-8111-111111111111", requestIp: null, schoolId: SCHOOL };
const SELF = { accountId: "33333333-3333-4333-8333-333333333333", requestIp: null, memberId: MEMBER, schoolId: SCHOOL };

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const WEBP_OUT = new Uint8Array([1, 2, 3]);

function deps(photos: Partial<PhotoStore> = {}, exhausted: string[] = []) {
  const d = {
    store: { schoolToday: vi.fn(), holderByCpf: vi.fn(), insertMember: vi.fn(), setStatus: vi.fn(), revealCpf: vi.fn(), revealEmail: vi.fn() },
    cpf: { digest: vi.fn(), seal: vi.fn(), open: vi.fn() },
    limiter: { hit: vi.fn(async (checks: readonly RateCheck[]) => ({ allowed: !checks.some((c) => exhausted.includes(c.rule.bucket.split(".")[0]!)), retryAfterSeconds: 60 })) },
    events: { record: vi.fn(async () => undefined) },
    imports: { snapshot: vi.fn(), apply: vi.fn() },
    tokens: { sign: vi.fn(), verify: vi.fn() },
    codes: { issue: vi.fn() },
    codeCrypto: { generate: vi.fn(), digest: vi.fn() },
    requests: { create: vi.fn(), approve: vi.fn(), reject: vi.fn(), revealRequestedCpf: vi.fn() },
    requestedValue: { seal: vi.fn(), open: vi.fn() },
    photos: {
      createDraft: vi.fn(async (_card, _path, upload: () => Promise<void>) => {
        await upload();
        return { photoId: PHOTO };
      }),
      submit: vi.fn(async () => "ok" as const),
      review: vi.fn(async () => ({ memberId: MEMBER })),
      viewable: vi.fn(async () => ({ path: `${MEMBER}/${FILE_ID}.webp`, status: "approved" as const })),
      ...photos,
    },
    photoFiles: {
      put: vi.fn(async () => undefined),
      remove: vi.fn(async () => undefined),
      purgeRetired: vi.fn(async () => 0),
      discardDrafts: vi.fn(async () => undefined),
      discardHouseholdDrafts: vi.fn(async () => undefined),
      read: vi.fn(async (): Promise<Uint8Array<ArrayBuffer> | null> => WEBP_OUT),
    },
    images: { portrait: vi.fn(async () => ({ webp: WEBP_OUT })) },
    newId: () => FILE_ID,
    hash: () => "h",
    now: () => 0,
  } satisfies MembershipDeps;
  return d;
}

describe("photo domain (D89)", () => {
  it("trusts the bytes, never the declared type", () => {
    expect(sniffImageType(JPEG)).toBe("jpeg");
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("png");
    expect(sniffImageType(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 "))).toBe("webp");
    expect(sniffImageType(new TextEncoder().encode("GIF89a"))).toBeNull();
    expect(sniffImageType(new TextEncoder().encode("<svg xmlns="))).toBeNull();
    expect(sniffImageType(new Uint8Array([0xff, 0xd8]))).toBeNull();
  });

  it("a rejection needs one of the 8 reasons; the note is optional and capped at 280", () => {
    expect(photoReviewInput.parse({ photoId: PHOTO, decision: "reject", reason: "bone_ou_chapeu", note: "  " })).toEqual({ photoId: PHOTO, decision: "reject", reason: "bone_ou_chapeu", note: null });
    expect(photoReviewInput.safeParse({ photoId: PHOTO, decision: "reject", reason: "", note: "" }).success).toBe(false);
    expect(photoReviewInput.safeParse({ photoId: PHOTO, decision: "reject", reason: "feio", note: "" }).success).toBe(false);
    expect(photoReviewInput.safeParse({ photoId: PHOTO, decision: "reject", reason: "com_filtro", note: "x".repeat(281) }).success).toBe(false);
    expect(photoReviewInput.parse({ photoId: PHOTO, decision: "approve", reason: "", note: "" })).toEqual({ photoId: PHOTO, decision: "approve" });
    expect(photoQueueQuery.parse({ page: "abc" }).page).toBe(1);
    expect(photoQueueQuery.parse({ page: "3" }).page).toBe(3);
  });
});

describe("uploadPhoto (US4.2)", () => {
  it("re-encodes, stores the draft under the member's own folder and sweeps the replaced draft", async () => {
    const d = deps();
    const result = await uploadPhoto(d, SELF, JPEG);
    expect(result).toEqual({ success: true, data: { photoId: PHOTO } });
    const path = `${MEMBER}/${FILE_ID}.webp`;
    expect(d.photos.createDraft).toHaveBeenCalledWith(expect.objectContaining({ memberId: MEMBER, schoolId: SCHOOL }), path, expect.any(Function));
    expect(d.photoFiles.put).toHaveBeenCalledWith(path, WEBP_OUT);
    expect(d.photoFiles.purgeRetired).toHaveBeenCalledWith(MEMBER);
  });

  it("refuses without a card, oversized or non-image bytes, and images the pipeline cannot use", async () => {
    expect((await uploadPhoto(deps(), { ...SELF, memberId: null }, JPEG)).success).toBe(false);
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big.set(JPEG);
    expect(await uploadPhoto(deps(), SELF, big)).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED", fields: { photo: [expect.stringContaining("5 MB")] } } });
    expect(await uploadPhoto(deps(), SELF, new TextEncoder().encode("<svg/>"))).toMatchObject({ success: false, error: { fields: { photo: [expect.stringContaining("Formato")] } } });

    const small = deps();
    small.images.portrait.mockResolvedValueOnce("too_small" as never);
    expect(await uploadPhoto(small, SELF, JPEG)).toMatchObject({ success: false, error: { fields: { photo: [expect.stringContaining("pequena")] } } });
    expect(small.photos.createDraft).not.toHaveBeenCalled();
  });

  it("maps an inactive card, and removes the file when the transaction fails after the upload", async () => {
    expect(await uploadPhoto(deps({ createDraft: vi.fn(async () => "card_inactive" as const) }), SELF, JPEG)).toMatchObject({ success: false, error: { code: "PRECONDITION_FAILED" } });

    const broken = deps({
      createDraft: vi.fn(async (_c, _p, upload: () => Promise<void>) => {
        await upload();
        throw new Error("commit failed");
      }),
    });
    await expect(uploadPhoto(broken, SELF, JPEG)).rejects.toThrow("commit failed");
    expect(broken.photoFiles.remove).toHaveBeenCalledWith([`${MEMBER}/${FILE_ID}.webp`]);
  });

  it("is rate limited before any decoding", async () => {
    const d = deps({}, ["photo_upload"]);
    expect(await uploadPhoto(d, SELF, JPEG)).toMatchObject({ success: false, error: { code: "RATE_LIMITED" } });
    expect(d.images.portrait).not.toHaveBeenCalled();
  });
});

describe("submitPhoto and reviewPhoto", () => {
  it("the member confirms only a live draft", async () => {
    expect((await submitPhoto(deps(), SELF, { photoId: PHOTO })).success).toBe(true);
    expect(await submitPhoto(deps({ submit: vi.fn(async () => "draft_expired" as const) }), SELF, { photoId: PHOTO })).toMatchObject({ error: { message: "Esta prévia venceu ou foi cancelada. Escolha a foto de novo." } });
    expect(await submitPhoto(deps({ submit: vi.fn(async () => "not_found" as const) }), SELF, { photoId: PHOTO })).toMatchObject({ error: { code: "NOT_FOUND", message: "Esta prévia venceu ou foi cancelada. Escolha a foto de novo." } });
    expect(await submitPhoto(deps(), SELF, { photoId: "nope" })).toMatchObject({ error: { code: "VALIDATION_FAILED" } });
  });

  it("staff decisions map every refusal and sweep the retired file", async () => {
    const d = deps();
    expect(await reviewPhoto(d, STAFF, { photoId: PHOTO, decision: "reject", reason: "oculos_escuros", note: "" })).toEqual({ success: true, data: { decision: "reject" } });
    expect(d.photos.review).toHaveBeenCalledWith(SCHOOL, { photoId: PHOTO, decision: "reject", reason: "oculos_escuros", note: null }, STAFF);
    expect(d.photoFiles.purgeRetired).toHaveBeenCalledWith(MEMBER);

    for (const [outcome, code] of [["own_photo", "FORBIDDEN"], ["replaced", "CONFLICT"], ["already_decided", "CONFLICT"], ["not_found", "NOT_FOUND"]] as const) {
      expect(await reviewPhoto(deps({ review: vi.fn(async () => outcome) }), STAFF, { photoId: PHOTO, decision: "approve" })).toMatchObject({ error: { code } });
    }
    expect((await reviewPhoto(deps(), { ...STAFF, schoolId: null }, { photoId: PHOTO, decision: "approve" })).success).toBe(false);
  });
});

describe("server image pipeline (V16)", () => {
  const SPEC = { width: 800, height: 1000, minWidth: 320, minHeight: 400 };

  it("crops to 4:5 WebP and drops EXIF/GPS", async () => {
    const input = await sharp({ create: { width: 1200, height: 900, channels: 3, background: "#7a5" } })
      .jpeg()
      .withExif({ IFD0: { Copyright: "secret", Artist: "someone" } })
      .toBuffer();
    expect((await sharp(input).metadata()).exif).toBeDefined();

    const out = await toPortraitWebp(new Uint8Array(input), SPEC);
    if (typeof out === "string") throw new Error(out);
    const meta = await sharp(out.webp).metadata();
    expect(meta).toMatchObject({ format: "webp", width: 800, height: 1000 });
    expect(meta.exif).toBeUndefined();
    expect(sniffImageType(out.webp)).toBe("webp");
  });

  it("refuses tiny images and garbage", async () => {
    const tiny = await sharp({ create: { width: 200, height: 200, channels: 3, background: "#000" } }).png().toBuffer();
    expect(await toPortraitWebp(new Uint8Array(tiny), SPEC)).toBe("too_small");
    expect(await toPortraitWebp(new Uint8Array([0xff, 0xd8, 0xff, 0, 1, 2, 3]), SPEC)).toBe("unreadable");
  });

  it("refuses sources above 25 megapixels (INPUT-3)", async () => {
    const huge = await sharp({ create: { width: 5001, height: 5000, channels: 3, background: "#000" } }).jpeg({ quality: 10 }).toBuffer();
    expect(await toPortraitWebp(new Uint8Array(huge), SPEC)).toBe("unreadable");
  });
});

describe("cancelPhotoDraft (D177)", () => {
  it("refuses a profile with no card, before the limiter and the storage", async () => {
    const d = deps();
    expect(await cancelPhotoDraft(d, { ...SELF, memberId: null })).toMatchObject({ error: { code: "FORBIDDEN" } });
    expect(d.limiter.hit).not.toHaveBeenCalled();
    expect(d.photoFiles.discardDrafts).not.toHaveBeenCalled();
  });

  it("is paced with the submit rules", async () => {
    const d = deps({}, ["photo_submit"]);
    expect(await cancelPhotoDraft(d, SELF)).toMatchObject({ error: { code: "RATE_LIMITED" } });
    expect(d.photoFiles.discardDrafts).not.toHaveBeenCalled();
  });

  it("discards the drafts of the session's own card only", async () => {
    const d = deps();
    expect(await cancelPhotoDraft(d, SELF)).toEqual({ success: true, data: null });
    expect(d.photoFiles.discardDrafts).toHaveBeenCalledExactlyOnceWith(MEMBER);
  });

  it("is idempotent: with nothing to cancel it is still a success", async () => {
    const d = deps();
    expect((await cancelPhotoDraft(d, SELF)).success).toBe(true);
    expect((await cancelPhotoDraft(d, SELF)).success).toBe(true);
  });
});

describe("photo files (D90)", () => {
  const VIEWER = { accountId: SELF.accountId, requestIp: null, memberId: MEMBER, schoolId: null };

  it("serves a photo the viewer may see, with the browser lifetime of its status", async () => {
    const d = deps();
    expect(await photoFile(d, VIEWER, { photoId: PHOTO })).toEqual({ success: true, data: { webp: WEBP_OUT, cacheSeconds: 86_400 } });
    expect(d.photos.viewable).toHaveBeenCalledWith(VIEWER, PHOTO);
    expect(d.photoFiles.read).toHaveBeenCalledWith(`${MEMBER}/${FILE_ID}.webp`);
    expect(PHOTO_BROWSER_CACHE_SECONDS).toEqual({ approved: 86_400, pending: 21_600, draft: 600 });
    expect(photoUrl(PHOTO)).toBe(`/api/fotos/${PHOTO}`);
  });

  it("answers NOT_FOUND alike for a bad id, a photo out of scope, a missing file and a profile with no scope", async () => {
    const hidden = deps({ viewable: vi.fn(async () => null) });
    const gone = deps();
    gone.photoFiles.read.mockResolvedValueOnce(null);
    for (const [d, viewer, photoId] of [
      [deps(), VIEWER, "not-a-uuid"],
      [hidden, VIEWER, PHOTO],
      [gone, VIEWER, PHOTO],
      [deps(), { ...VIEWER, memberId: null }, PHOTO],
    ] as const) {
      const result = await photoFile(d, viewer, { photoId });
      expect(result.success ? null : result.error.code).toBe("NOT_FOUND");
    }
    expect(hidden.photoFiles.read).not.toHaveBeenCalled();
  });

  it("is rate limited per account, and says so without reading the file", async () => {
    const d = deps({}, ["photo_view"]);
    const result = await photoFile(d, VIEWER, { photoId: PHOTO });
    expect(result.success ? null : result.error).toMatchObject({ code: "RATE_LIMITED", retryAfterSeconds: 60 });
    expect(d.photoFiles.read).not.toHaveBeenCalled();
    expect(d.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "rate_limit.photo_view", statusCode: 429 }));
  });
});

describe("card state (US4.1, D89)", () => {
  const photo = { approved: false, pending: false, rejected: false };
  it("the card status wins, then validity, then the photo; an approved photo keeps it active while a new one waits", () => {
    expect(cardState({ status: "suspended", expired: true, photo: { ...photo, approved: true } })).toBe("suspended");
    expect(cardState({ status: "graduated", expired: false, photo })).toBe("graduated");
    expect(cardState({ status: "active", expired: true, photo: { ...photo, approved: true } })).toBe("expired");
    expect(cardState({ status: "active", expired: false, photo: { approved: true, pending: true, rejected: true } })).toBe("active");
    expect(cardState({ status: "active", expired: false, photo: { ...photo, pending: true, rejected: true } })).toBe("photo_pending");
    expect(cardState({ status: "active", expired: false, photo: { ...photo, rejected: true } })).toBe("photo_rejected");
    expect(cardState({ status: "active", expired: false, photo })).toBe("photo_missing");
  });
});

describe("demo mode (D121)", () => {
  it("refuses a photo before the pipeline runs", async () => {
    const d = { ...deps(), demo: true };
    const r = await uploadPhoto(d, SELF, JPEG);
    expect(r).toMatchObject({ success: false, error: { message: "Na demonstração, o envio de fotos e logos está desligado." } });
    expect(d.images.portrait).not.toHaveBeenCalled();
    expect(d.photos.createDraft).not.toHaveBeenCalled();
  });
});
