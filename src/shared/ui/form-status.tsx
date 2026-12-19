import type { ReactNode } from "react";
import type { Result } from "@/shared/kernel/result";
import { Alert } from "./alert";
import { ErrorExplanation } from "./error-details";
import { ErrorToast } from "./error-toast";

export type FormState = Result<unknown> | null;

/** Field errors of a failed action, by field name. */
export function fieldErrors(state: FormState, name: string): string[] | undefined {
  return state && !state.success ? state.error.fields?.[name] : undefined;
}

/**
 * The form-level message of a failed action. Field-only validation failures and conflicts (D177: a taken
 * identifier) are shown next to the fields instead, so only the toast (D164) appears for them.
 */
export function FormError({ state, title = "Não foi possível continuar", details, children }: { state: FormState; title?: string; /** Replaces the generic explanation of the error code when the screen knows better. */ details?: ReactNode; children?: ReactNode }) {
  if (!state || state.success) return null;
  const { code, message, fields } = state.error;
  const fieldOnly = (code === "VALIDATION_FAILED" || code === "CONFLICT") && fields && !fields._form && Object.keys(fields).length > 0;
  if (fieldOnly) return <ErrorToast state={state} title="Confira os campos destacados." />;
  return (
    <>
      <ErrorToast state={state} title={title} description={message} />
      <Alert tone={code === "RATE_LIMITED" ? "warning" : "danger"} title={title} details={details ?? <ErrorExplanation code={code} fields={fields} title={title} />}>
        {message}
        {children}
      </Alert>
    </>
  );
}
