import type { Actor } from "@/modules/identity";
import { SchoolPushCapForm, schoolPushControl, viewerOf } from "@/modules/notifications";
import { saveSchoolPushCapAction } from "./push-actions";

/** D168, tab "Notificações": how many push notices a week the institution may send. */
export async function SchoolPush({ actor, schoolId }: { actor: Actor; schoolId: string }) {
  const control = await schoolPushControl(viewerOf(actor), schoolId);
  if (!control) return <p className="text-body-md text-muted-foreground">Não foi possível ler o limite de notificações desta instituição.</p>;
  return <SchoolPushCapForm schoolId={schoolId} control={control} action={saveSchoolPushCapAction} />;
}
