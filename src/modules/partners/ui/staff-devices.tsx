"use client";

import { MonitorSmartphone } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { Button } from "@/shared/ui/button";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { formatDateTimeShort } from "@/shared/ui/format";
import { FormError, type FormState } from "@/shared/ui/form-status";
import { toast } from "@/shared/ui/toast-store";
import type { StaffDeviceView, StaffView } from "../application/read-models";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

function DeviceRow({ staff, device, action }: { staff: StaffView; device: StaffDeviceView; action: Action }) {
  const [confirming, setConfirming] = useState(false);
  const [, startTransition] = useTransition();
  const [state, run, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      setConfirming(false);
      toast.success("Aparelho desligado.");
    }
    return result;
  }, null);
  const send = () => {
    const data = new FormData();
    data.set("staffId", staff.id);
    data.set("deviceId", device.deviceId);
    startTransition(() => run(data));
  };
  const name = device.label ?? "Aparelho";
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2">
      <p className="min-w-0 text-body-md">
        <span className="font-semibold">{name}</span>
        <span className="text-muted-foreground"> · liberado em {formatDateTimeShort(device.enrolledAt)} · último uso {formatDateTimeShort(device.lastUsedAt)}</span>
      </p>
      <Button variant="danger-ghost" size="sm" onPress={() => setConfirming(true)}>Desligar<span className="sr-only"> {name} de {staff.displayName}</span></Button>
      <ConfirmDialog
        isOpen={confirming}
        onOpenChange={setConfirming}
        title={`Desligar ${name}?`}
        description={`${staff.displayName} sai do balcão neste aparelho e precisa digitar o código de atendente para entrar de novo. Os outros atendentes deste aparelho continuam entrando.`}
        confirmLabel="Desligar aparelho"
        pending={pending}
        onConfirm={send}
      >
        <FormError state={state} title="Não foi possível desligar" />
      </ConfirmDialog>
    </li>
  );
}

/** D139 — the devices released for one attendant ("2 aparelhos"), each with a "Desligar". Nothing renders without devices. */
export function StaffDevices({ staff, devices, revoke }: { staff: StaffView; devices: readonly StaffDeviceView[]; revoke: Action }) {
  if (devices.length === 0) return null;
  return (
    <details className="w-full text-body-md">
      <summary className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-brand-text">
        <MonitorSmartphone aria-hidden className="size-4" />
        {devices.length === 1 ? "1 aparelho" : `${devices.length} aparelhos`}
      </summary>
      <ul className="flex flex-col divide-y divide-border">
        {devices.map((d) => (
          <DeviceRow key={d.deviceId} staff={staff} device={d} action={revoke} />
        ))}
      </ul>
    </details>
  );
}
