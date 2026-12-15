import { startTransition as reactStartTransition, type FormEvent, type TransitionStartFunction } from "react";

/**
 * Submit handler for a form driven by `useActionState`. A plain `<form action={fn}>` makes React
 * reset every field once the action ends, so a refused submit would wipe what the person typed.
 * This sends the same FormData from `onSubmit` instead, and the fields stay as they are.
 * Keep `action={submit}` next to it: the prevented event skips it, and before hydration it stops the
 * browser from sending the fields in the URL.
 */
export function keepFormSubmit(submit: (data: FormData) => void, startTransition: TransitionStartFunction = reactStartTransition) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => submit(data));
  };
}
