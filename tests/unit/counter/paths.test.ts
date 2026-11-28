import { describe, expect, it, vi } from "vitest";
import { decodeShift, deviceIdOfOrigin, encodeShift, LINK_BASE_PATH, linkPath, linkPhotoPrefix, PHOTO_PATH_PREFIX, sameOrigin, SHIFT_COOKIE_PATH, type Shift } from "@/modules/counter/domain/shift";

const KEY = Buffer.alloc(32, 7).toString("base64");
vi.mock("@/shared/infrastructure/env", () => ({ serverEnv: () => ({ COOKIE_KEYS: { k1: KEY }, COOKIE_ACTIVE_KID: "k1" }) }));

const { readPhotoLink, signPhotoLink } = await import("@/modules/counter/infrastructure/photo-link");

const PHOTO = "66666666-6666-4666-8666-666666666666";
const PARTNER = "22222222-2222-4222-8222-222222222222";
const STAFF = "33333333-3333-4333-8333-333333333333";

describe("the photo URL lives inside the shift cookie's path", () => {
  it("a cookie is only sent to URLs under its path, so the two can never drift apart", () => {
    const url = signPhotoLink(PHOTO, PARTNER, STAFF, 1_900_000_000_000);
    expect(url.startsWith(`${SHIFT_COOKIE_PATH}/`)).toBe(true);
    expect(PHOTO_PATH_PREFIX.startsWith(`${SHIFT_COOKIE_PATH}/`)).toBe(true);
    expect(SHIFT_COOKIE_PATH).toBe("/parceiro");
  });

  it("the link still verifies, bound to its photo, store and attendant", () => {
    const url = signPhotoLink(PHOTO, PARTNER, STAFF, 1_900_000_000_000);
    expect(readPhotoLink(url.slice(PHOTO_PATH_PREFIX.length + 1))).toEqual({ photoId: PHOTO, partnerId: PARTNER, staffId: STAFF, expiresAt: 1_900_000_000_000 + 10 * 60_000 });
    expect(readPhotoLink("forged.k1.token")).toBeNull();
  });
});

describe("the counter link's paths (D139)", () => {
  const CODE = "k7m29qxa4b";

  it("the photo URL of a link lives inside the link's cookie path, whatever the code", () => {
    const url = signPhotoLink(PHOTO, PARTNER, STAFF, 1_900_000_000_000, "device", linkPhotoPrefix(CODE));
    expect(url.startsWith(`${linkPath(CODE)}/`)).toBe(true);
    expect(linkPath(CODE)).toBe(`${LINK_BASE_PATH}/${CODE}`);
    expect(LINK_BASE_PATH).toBe("/balcao");
    expect(linkPhotoPrefix(CODE)).toBe(`/balcao/${CODE}/foto`);
    // the path is routing, the token is the proof: it carries its origin
    expect(readPhotoLink(url.slice(linkPhotoPrefix(CODE).length + 1), "device")).toMatchObject({ photoId: PHOTO, partnerId: PARTNER, staffId: STAFF });
  });

  it("a photo token of one origin never verifies as the other", () => {
    const owner = signPhotoLink(PHOTO, PARTNER, STAFF, 1_900_000_000_000).slice(PHOTO_PATH_PREFIX.length + 1);
    const link = signPhotoLink(PHOTO, PARTNER, STAFF, 1_900_000_000_000, "device", linkPhotoPrefix(CODE)).slice(linkPhotoPrefix(CODE).length + 1);
    expect(readPhotoLink(owner, "account")).not.toBeNull();
    expect(readPhotoLink(owner, "device")).toBeNull();
    expect(readPhotoLink(link, "device")).not.toBeNull();
    expect(readPhotoLink(link, "account")).toBeNull();
  });

  it("the owner's counter and the link never share a cookie path", () => {
    expect(linkPath(CODE).startsWith(`${SHIFT_COOKIE_PATH}/`)).toBe(false);
    expect(PHOTO_PATH_PREFIX.startsWith(`${LINK_BASE_PATH}/`)).toBe(false);
  });
});

describe("a shift is bound to its origin (D139)", () => {
  const DEVICE = "99999999-9999-4999-8999-999999999999";
  const shift = (origin: Shift["origin"]): Shift => ({ origin, partnerId: PARTNER, staffId: STAFF, startedAt: 1_900_000_000_000, lastAt: 1_900_000_060_000 });

  it("round-trips for an account and for a device, keeping the two apart on the wire", () => {
    const account = shift({ kind: "account", id: "11111111-1111-4111-8111-111111111111" });
    const device = shift({ kind: "device", id: DEVICE });
    expect(decodeShift(encodeShift(account))).toEqual(account);
    expect(decodeShift(encodeShift(device))).toEqual(device);
    expect(encodeShift(account).startsWith("a:")).toBe(true);
    expect(encodeShift(device).startsWith("d:")).toBe(true);
  });

  it("an account id is never accepted as a device id, nor the other way around", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    expect(sameOrigin({ kind: "account", id }, { kind: "account", id })).toBe(true);
    expect(sameOrigin({ kind: "account", id }, { kind: "device", id })).toBe(false);
    expect(sameOrigin({ kind: "device", id }, { kind: "device", id: DEVICE })).toBe(false);
    expect(deviceIdOfOrigin({ kind: "device", id: DEVICE })).toBe(DEVICE);
    expect(deviceIdOfOrigin({ kind: "account", id })).toBeNull();
  });

  it("a cookie in the old format (no origin tag) is simply invalid: the shift lasts at most 12 hours", () => {
    expect(decodeShift(`11111111-1111-4111-8111-111111111111|${PARTNER}|${STAFF}|1|2`)).toBeNull();
  });
});
