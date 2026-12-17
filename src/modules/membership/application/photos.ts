import { formatWait, RATE_LIMITS } from "@/modules/security";
import { DEMO_NO_UPLOAD } from "@/shared/domain/demo";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { PHOTO_BROWSER_CACHE_SECONDS, PHOTO_MAX_BYTES, photoFileInput, photoPath, photoReviewInput, sniffImageType, submitPhotoInput } from "../domain/photo";
import type { DraftOutcome, MemberCard, MemberSelf, MembershipActor, MembershipDeps, PhotoViewer } from "./ports";
import { throttle } from "./throttle";

const UPLOAD_RULES = { account: RATE_LIMITS.photoUploadAccount, school: RATE_LIMITS.photoUploadSchool };
const SUBMIT_RULES = { account: RATE_LIMITS.photoSubmitAccount, school: RATE_LIMITS.photoSubmitSchool };
const REVIEW_RULES = { account: RATE_LIMITS.memberWriteAccount, school: RATE_LIMITS.memberWriteSchool };

const PREVIEW_GONE = "Esta prévia venceu ou foi cancelada. Escolha a foto de novo.";
const CARD_INACTIVE = "Sua carteirinha não está ativa. Fale com a escola antes de enviar a foto.";
const photoError = (message: string) => fail("VALIDATION_FAILED", { message, fields: { photo: [message] } });

function cardOf(self: MemberSelf): MemberCard | null {
  return self.memberId && self.schoolId ? { ...self, memberId: self.memberId, schoolId: self.schoolId } : null;
}

/**
 * US4.2 — the member sends a photo of their OWN card (D89). The bytes decide the type, the server
 * re-encodes it (4:5 around the face, no metadata) and it waits as a draft until confirmed.
 */
export async function uploadPhoto(deps: MembershipDeps, self: MemberSelf, bytes: Uint8Array): Promise<Result<{ photoId: string }>> {
  if (deps.demo) return photoError(DEMO_NO_UPLOAD); // D121: refused before the limiter, the sniffing and any storage (the action has already read the file)
  const card = cardOf(self);
  if (!card) return fail("FORBIDDEN");
  const limited = await throttle(deps, card, UPLOAD_RULES, "photo_upload");
  if (limited) return limited;
  if (bytes.length === 0) return photoError("Escolha uma foto.");
  if (bytes.length > PHOTO_MAX_BYTES) return photoError("Foto grande demais. O limite é 5 MB.");
  if (!sniffImageType(bytes)) return photoError("Formato não aceito. Envie uma foto JPG, PNG ou WebP.");

  const image = await deps.images.portrait(bytes);
  if (image === "unreadable") return photoError("Não conseguimos abrir esta foto. Tire outra ou escolha um arquivo diferente.");
  if (image === "too_small") return photoError("Foto pequena demais. Use a câmera do celular ou um arquivo maior.");

  const path = photoPath(card.memberId, deps.newId());
  let outcome: DraftOutcome;
  try {
    outcome = await deps.photos.createDraft(card, path, () => deps.photoFiles.put(path, image.webp));
  } catch (error) {
    // The row rolled back; a file that did reach the bucket must not stay behind.
    await deps.photoFiles.remove([path]).catch(() => undefined);
    throw error;
  }
  if (outcome === "forbidden") return fail("FORBIDDEN");
  if (outcome === "card_inactive") return fail("PRECONDITION_FAILED", { message: CARD_INACTIVE });
  await deps.photoFiles.purgeRetired(card.memberId);
  return ok({ photoId: outcome.photoId });
}

/** The member confirms the draft they previewed: it goes to the school's queue. */
export async function submitPhoto(deps: MembershipDeps, self: MemberSelf, raw: { photoId: string }): Promise<Result<{ photoId: string }>> {
  const card = cardOf(self);
  if (!card) return fail("FORBIDDEN");
  const limited = await throttle(deps, card, SUBMIT_RULES, "photo_submit");
  if (limited) return limited;
  const parsed = submitPhotoInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);

  const outcome = await deps.photos.submit(card, parsed.data.photoId);
  if (outcome === "not_found") return fail("NOT_FOUND", { message: PREVIEW_GONE });
  if (outcome === "draft_expired") return fail("PRECONDITION_FAILED", { message: PREVIEW_GONE });
  if (outcome === "card_inactive") return fail("PRECONDITION_FAILED", { message: CARD_INACTIVE });
  await deps.photoFiles.purgeRetired(card.memberId);
  deps.analytics?.track("photo_submitted", { school_id: card.schoolId });
  return ok({ photoId: parsed.data.photoId });
}

/** D177 — "Cancelar": the member throws their own unsent preview away. Idempotent: no draft is still a success. */
export async function cancelPhotoDraft(deps: MembershipDeps, self: MemberSelf): Promise<Result<null>> {
  const card = cardOf(self);
  if (!card) return fail("FORBIDDEN");
  const limited = await throttle(deps, card, SUBMIT_RULES, "photo_cancel");
  if (limited) return limited;
  await deps.photoFiles.discardDrafts(card.memberId);
  return ok(null);
}

/** US4.3 — school staff approve or reject a pending photo of their own school. Audited. */
export async function reviewPhoto(deps: MembershipDeps, actor: MembershipActor, raw: Record<string, string>): Promise<Result<{ decision: "approve" | "reject" }>> {
  const schoolId = actor.schoolId;
  if (!schoolId) return fail("FORBIDDEN");
  const limited = await throttle(deps, { ...actor, schoolId }, REVIEW_RULES, "member_write");
  if (limited) return limited;
  const parsed = photoReviewInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);

  const outcome = await deps.photos.review(schoolId, parsed.data, actor);
  if (outcome === "not_found") return fail("NOT_FOUND", { message: "Esta foto não está mais na fila." });
  if (outcome === "already_decided") return fail("CONFLICT", { message: "Esta foto já foi decidida por outra pessoa da equipe." });
  if (outcome === "replaced") return fail("CONFLICT", { message: "O membro enviou outra foto no lugar desta. Atualize a fila." });
  if (outcome === "own_photo") return fail("FORBIDDEN", { message: "Ninguém aprova a própria foto. Peça para outra pessoa da equipe." });
  await deps.photoFiles.purgeRetired(outcome.memberId);
  deps.analytics?.track("photo_reviewed", { school_id: schoolId, decision: parsed.data.decision === "approve" ? "approved" : "rejected" });
  return ok({ decision: parsed.data.decision });
}

export interface PhotoFile {
  webp: Uint8Array<ArrayBuffer>;
  /** How long this browser may keep it (D90). */
  cacheSeconds: number;
}

/**
 * D90 — the bytes behind `/api/fotos/<id>`. Anything the viewer may not see is NOT_FOUND, the same
 * answer as an id that does not exist, so the route never confirms that a photo exists.
 */
export async function photoFile(deps: Pick<MembershipDeps, "photos" | "photoFiles" | "limiter" | "events">, viewer: PhotoViewer, raw: { photoId: string }): Promise<Result<PhotoFile>> {
  const parsed = photoFileInput.safeParse(raw);
  if (!parsed.success || (!viewer.memberId && !viewer.schoolId)) return fail("NOT_FOUND");
  const [verdict, photo] = await Promise.all([
    deps.limiter.hit([{ rule: RATE_LIMITS.photoViewAccount, key: viewer.budgetAccountId ?? viewer.accountId }]),
    deps.photos.viewable(viewer, parsed.data.photoId),
  ]);
  if (!verdict.allowed) {
    await deps.events.record({
      kind: "rate_limit.photo_view", severity: "warning", statusCode: 429, actorAccountId: viewer.budgetAccountId ?? viewer.accountId, schoolId: viewer.schoolId, ip: viewer.requestIp,
    });
    return fail("RATE_LIMITED", {
      message: `Muitas fotos seguidas. Aguarde ${formatWait(verdict.retryAfterSeconds)} e atualize a página.`,
      retryAfterSeconds: verdict.retryAfterSeconds,
    });
  }
  if (!photo) return fail("NOT_FOUND");
  const webp = await deps.photoFiles.read(photo.path);
  if (!webp) return fail("NOT_FOUND");
  return ok({ webp, cacheSeconds: PHOTO_BROWSER_CACHE_SECONDS[photo.status] });
}
