import { describe, expect, it, vi } from "vitest";
import { confirmAccountDeletion, requestAccountDeletionCode, type AccountDeletionDeps } from "@/modules/membership/application/account-deletion";

const actor = { accountId: "me", requestIp: null };

function deps(over: Partial<AccountDeletionDeps> = {}, allowed = true) {
  const d: AccountDeletionDeps = {
    store: { blocker: vi.fn(async () => null), saveCode: vi.fn(async () => ({ email: "eu@x.test", fullName: "Eu" })), confirm: vi.fn(async () => "wrong" as const) },
    newCode: () => "123456",
    codeDigest: (c) => `d:${c}`,
    sendCode: vi.fn(async () => true),
    photoFiles: { remove: vi.fn(async () => undefined) },
    accounts: { remove: vi.fn(async () => 0) },
    endSession: vi.fn(async () => undefined),
    limiter: { hit: vi.fn(async () => ({ allowed, retryAfterSeconds: 60 })) },
    events: { record: vi.fn(async () => undefined) },
    ...over,
  };
  return d;
}

describe("requestAccountDeletionCode (D148)", () => {
  it("stores only the digest and mails the code to the account's own e-mail", async () => {
    const d = deps();
    expect(await requestAccountDeletionCode(d, actor)).toEqual({ success: true, data: { sent: true } });
    expect(d.store.saveCode).toHaveBeenCalledWith("me", "d:123456");
    expect(d.sendCode).toHaveBeenCalledWith({ email: "eu@x.test", fullName: "Eu" }, "123456");
  });

  it("refuses a staff account or a minor before sending anything, and a failed mail says so", async () => {
    const blocked = deps({ store: { ...deps().store, blocker: vi.fn(async () => "has_role" as const) } });
    const r = await requestAccountDeletionCode(blocked, actor);
    expect(!r.success && r.error.code).toBe("PRECONDITION_FAILED");
    expect(blocked.sendCode).not.toHaveBeenCalled();
    const noMail = await requestAccountDeletionCode(deps({ sendCode: vi.fn(async () => false) }), actor);
    expect(!noMail.success && noMail.error.code).toBe("UNAVAILABLE");
    const limited = await requestAccountDeletionCode(deps({}, false), actor);
    expect(!limited.success && limited.error.code).toBe("RATE_LIMITED");
  });
});

describe("confirmAccountDeletion (D148)", () => {
  it("a wrong or malformed code changes nothing", async () => {
    const d = deps();
    const bad = await confirmAccountDeletion(d, actor, { code: "12a" });
    expect(!bad.success && bad.error.fields?.code).toBeTruthy();
    const wrong = await confirmAccountDeletion(d, actor, { code: "654321" });
    expect(!wrong.success && wrong.error.fields?.code).toBeTruthy();
    expect(d.accounts.remove).not.toHaveBeenCalled();
    expect(d.endSession).not.toHaveBeenCalled();
  });

  it("the right code removes the files, ends the session and deletes the other logins and the person's own", async () => {
    const d = deps({ store: { ...deps().store, confirm: vi.fn(async () => ({ erased: 2, photoPaths: ["a.webp"], accountIds: ["dep"] })) } });
    expect(await confirmAccountDeletion(d, actor, { code: " 123456 " })).toEqual({ success: true, data: { deleted: true } });
    expect(d.store.confirm).toHaveBeenCalledWith("me", "d:123456", null);
    expect(d.photoFiles.remove).toHaveBeenCalledWith(["a.webp"]);
    expect(d.endSession).toHaveBeenCalled();
    expect(d.accounts.remove).toHaveBeenCalledWith(["dep", "me"]);
    expect(d.events.record).not.toHaveBeenCalled();
  });

  it("a login left in Auth after the erasure is reported, not raised", async () => {
    const d = deps({ store: { ...deps().store, confirm: vi.fn(async () => ({ erased: 1, photoPaths: [], accountIds: [] })) }, accounts: { remove: vi.fn(async () => 1) } });
    expect((await confirmAccountDeletion(d, actor, { code: "123456" })).success).toBe(true);
    expect(d.events.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "account_deletion.auth_pending" }));
  });
});
