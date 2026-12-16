"use server";

import { revalidatePath, updateTag } from "next/cache";
import { brandActor, brandDeps, BRAND_ICONS_TAG, resetBrandIcon, uploadBrandIcon } from "@/modules/brand";
import { requireActor, type FormState } from "@/modules/identity";
import { formText } from "@/shared/kernel/form-data";
import { fail, type Result } from "@/shared/kernel/result";

/** Super admin actions of the icons (D131): the use case checks super admin; the layout and manifest read the icons again afterwards. */
async function run<T>(handler: (actor: ReturnType<typeof brandActor>) => Promise<Result<T>>): Promise<FormState> {
  const result = await handler(brandActor(await requireActor("admin")));
  if (result.success) {
    updateTag(BRAND_ICONS_TAG);
    revalidatePath("/admin/site");
  }
  return result;
}

export async function uploadIconAction(_: FormState, data: FormData): Promise<FormState> {
  const file = data.get("icon");
  if (!(file instanceof File) || file.size === 0) return fail("VALIDATION_FAILED", { message: "Escolha o arquivo do ícone.", fields: { icon: ["Escolha o arquivo do ícone."] } });
  const bytes = new Uint8Array(await file.arrayBuffer());
  return run((actor) => uploadBrandIcon(brandDeps(), actor, formText(data, "slot"), bytes));
}

export async function resetIconAction(_: FormState, data: FormData): Promise<FormState> {
  return run((actor) => resetBrandIcon(brandDeps(), actor, formText(data, "slot")));
}
