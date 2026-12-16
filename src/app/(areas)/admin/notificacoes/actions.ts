"use server";

import { revalidatePath } from "next/cache";
import { requireActor, type FormState } from "@/modules/identity";
import { platformNoticeDeps, previewPlatformNotice, savePlatformPushSettings, sendPlatformNotice, viewerOf, type PlatformNoticeRaw } from "@/modules/notifications";
import { formText } from "@/shared/kernel/form-data";

/** D155 — super admin only: `requireActor("admin")` here, `app.is_super_admin()` inside every SQL function. */

const noticeRaw = (data: FormData): PlatformNoticeRaw => ({
  kind: formText(data, "kind"), title: formText(data, "title"), body: formText(data, "body"), link: formText(data, "link"), scope: formText(data, "scope"),
  ids: data.getAll("ids").filter((v): v is string => typeof v === "string" && v !== ""),
  roles: data.getAll("roles").filter((v): v is string => typeof v === "string"),
});

/** Fields: scope, ids (repeated), roles (repeated). Returns `{ accounts, devices }`. */
export async function previewPlatformNoticeAction(_: FormState, data: FormData): Promise<FormState> {
  return previewPlatformNotice(platformNoticeDeps(), viewerOf(await requireActor("admin")), noticeRaw(data));
}

/** Fields: kind ("system"|"notice"), title, body, link (optional), scope, ids (repeated), roles (repeated). Returns `{ recipients, pushQueued }`. */
export async function sendPlatformNoticeAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await sendPlatformNotice(platformNoticeDeps(), viewerOf(await requireActor("admin")), noticeRaw(data));
  if (result.success) revalidatePath("/admin/notificacoes");
  return result;
}

/** Fields: pausedAll (checkbox), pausedSources (repeated checkbox values), maxWeeklyCap (0 to 7). */
export async function savePlatformPushSettingsAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await savePlatformPushSettings(platformNoticeDeps(), viewerOf(await requireActor("admin")), {
    pausedAll: data.has("pausedAll") ? formText(data, "pausedAll") || "on" : "",
    pausedSources: data.getAll("pausedSources").filter((v): v is string => typeof v === "string"),
    maxWeeklyCap: formText(data, "maxWeeklyCap"),
  });
  if (result.success) revalidatePath("/admin/notificacoes");
  return result;
}
