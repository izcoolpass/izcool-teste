"use client";

import { Building2, ChevronRight, CreditCard, Network, ShieldCheck, Store, Users } from "lucide-react";
import { useActionState, type ReactNode } from "react";
import { STATUS_LABEL } from "@/shared/ui/badge";
import { profileKey, profileLabel, type Profile } from "../domain/profiles";
import { FormError, type FormState } from "@/shared/ui/form-status";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

function iconFor(profile: Profile): ReactNode {
  if (profile.kind === "card") return <CreditCard />;
  if (profile.kind === "guardian" || profile.kind === "dependent") return <Users />;
  if (profile.role === "super_admin") return <ShieldCheck />;
  if (profile.role === "network_admin") return <Network />;
  if (profile.role === "partner_owner") return <Store />;
  return <Building2 />;
}

/** "Como você quer entrar?" — one large target per profile (D49). */
export function ProfilePicker({ profiles, action, next }: { profiles: readonly Profile[]; action: Action; next: string | null }) {
  const [state, submit, pending] = useActionState(action, null);
  return (
    <div className="flex flex-col gap-3">
      <FormError state={state} />
      <ul className="flex flex-col gap-3">
        {profiles.map((profile) => (
          <li key={profileKey(profile)}>
            <form action={submit}>
              <input type="hidden" name="profile" value={profileKey(profile)} />
              {next ? <input type="hidden" name="next" value={next} /> : null}
              <button
                type="submit"
                disabled={pending}
                className="flex min-h-16 w-full items-center gap-3 rounded-card border border-border bg-card px-4 py-3 text-left outline-none transition-colors hover:border-border-strong focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-wait [&>svg]:size-5"
              >
                <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-control bg-brand-soft text-brand-soft-foreground [&_svg]:size-5">
                  {iconFor(profile)}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-semibold">{profileLabel(profile)}</span>
                  <span className="truncate text-body-md text-muted-foreground">
                    {profile.scopeName}
                    {profile.kind === "card" && profile.status !== "active" ? ` · ${STATUS_LABEL[profile.status].label}` : ""}
                    {(profile.kind === "guardian" || profile.kind === "dependent") && profile.memberStatus !== "active" ? ` · ${STATUS_LABEL[profile.memberStatus].label}` : ""}
                  </span>
                </span>
                <ChevronRight aria-hidden className="text-muted-foreground" />
              </button>
            </form>
          </li>
        ))}
      </ul>
    </div>
  );
}
