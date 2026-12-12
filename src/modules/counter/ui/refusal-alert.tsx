import { Alert } from "@/shared/ui/alert";
import { FormError, type FormState } from "@/shared/ui/form-status";
import { linkRefusalOf, refusalText, type LinkRefusal } from "../domain/link-refusal";
import { refusalTitle, refusalTone } from "../domain/link-screen";

/** One typed refusal of the counter link (D159): what happened as the title, what to do as the body. */
export function RefusalNotice({ refusal }: { refusal: LinkRefusal }) {
  return <Alert tone={refusalTone(refusal)} title={refusalTitle(refusal)}>{refusalText(refusal).message}</Alert>;
}

/**
 * The error of a counter form. A typed refusal explains itself; anything else keeps the generic alert, without
 * the generic "permissão do perfil / coordenação" explanation, which never fits a store counter.
 */
export function RefusalAlert({ state, title }: { state: FormState; title: string }) {
  const refusal = linkRefusalOf(state);
  if (refusal) return <RefusalNotice refusal={refusal} />;
  // `false` drops the generic explanation of FORBIDDEN (it points to the school); the message says what happened.
  return <FormError state={state} title={title} details={state && !state.success && state.error.code === "FORBIDDEN" ? false : undefined} />;
}
