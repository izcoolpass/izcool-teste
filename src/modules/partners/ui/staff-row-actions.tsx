"use client";

import { KeyRound, UserRoundCheck, UserRoundX } from "lucide-react";
import { useState } from "react";
import { ActionMenu } from "@/shared/ui/action-menu";
import type { FormState } from "@/shared/ui/form-status";
import type { LocationView, StaffView } from "../application/read-models";
import { PinDialog, StaffDialog, useStaffStatus } from "./staff-dialogs";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

export interface StaffActions {
  save: Action;
  pin: Action;
  status: Action;
}

/** One attendant row's actions: "Editar" stays visible, the secondary ones live in a menu named after the attendant. */
export function StaffRowActions({ staff, locations, actions }: { staff: StaffView; locations: readonly LocationView[]; actions: StaffActions }) {
  const [pinOpen, setPinOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const status = useStaffStatus({ staff, action: actions.status, controlled: { open: confirming, onOpenChange: setConfirming } });
  return (
    <div className="flex items-center gap-1">
      <StaffDialog staff={staff} locations={locations} action={actions.save} />
      <ActionMenu
        pending={status.pending}
        label={`Mais ações de ${staff.displayName}`}
        items={[
          { id: "pin", label: "Trocar PIN", icon: <KeyRound />, onAction: () => setPinOpen(true) },
          status.suspending
            ? { id: "suspend", label: "Suspender", icon: <UserRoundX />, destructive: true, onAction: () => setConfirming(true) }
            : { id: "reactivate", label: "Reativar", icon: <UserRoundCheck />, onAction: status.send },
        ]}
      />
      <PinDialog staff={staff} action={actions.pin} controlled={{ open: pinOpen, onOpenChange: setPinOpen }} />
      {status.node}
    </div>
  );
}
