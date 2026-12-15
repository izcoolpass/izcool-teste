"use client";

import { UserRoundCheck, UserRoundX } from "lucide-react";
import { useState } from "react";
import { ActionMenu } from "@/shared/ui/action-menu";
import { Button } from "@/shared/ui/button";
import type { FormState } from "@/shared/ui/form-status";
import type { LocationView, StaffView } from "../application/read-models";
import { ShowPinButton, type ShowPinAction } from "./show-pin-button";
import { PinDialog, StaffDialog, useStaffStatus } from "./staff-dialogs";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

export interface StaffActions {
  save: Action;
  pin: Action;
  showPin: ShowPinAction;
  status: Action;
}

/** One attendant row's actions: "Editar", "Mostrar PIN" and "Trocar PIN" stay visible, suspending lives in a menu named after the attendant. */
export function StaffRowActions({ staff, locations, actions }: { staff: StaffView; locations: readonly LocationView[]; actions: StaffActions }) {
  const [pinOpen, setPinOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const status = useStaffStatus({ staff, action: actions.status, controlled: { open: confirming, onOpenChange: setConfirming } });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <StaffDialog staff={staff} locations={locations} action={actions.save} />
      <ShowPinButton staff={staff} action={actions.showPin} onChangePin={() => setPinOpen(true)} />
      <Button variant="secondary" size="sm" onPress={() => setPinOpen(true)}>
        Trocar PIN<span className="sr-only"> de {staff.displayName}</span>
      </Button>
      <ActionMenu
        pending={status.pending}
        label={`Mais ações de ${staff.displayName}`}
        items={[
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
