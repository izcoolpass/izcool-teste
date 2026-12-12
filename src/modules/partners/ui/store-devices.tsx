"use client";

import { MonitorSmartphone } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { Button } from "@/shared/ui/button";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { formatDateTimeShort } from "@/shared/ui/format";
import { FormError, type FormState } from "@/shared/ui/form-status";
import { toast } from "@/shared/ui/toast-store";
import type { CounterDeviceView } from "../application/read-models";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

function DeviceRow({ device, action }: { device: CounterDeviceView; action: Action }) {
  const [confirming, setConfirming] = useState(false);
  const [, startTransition] = useTransition();
  const [state, run, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      setConfirming(false);
      toast.success("Aparelho desconectado.");
    }
    return result;
  }, null);
  const send = () => {
    const data = new FormData();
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
      <Button variant="danger-ghost" size="sm" onPress={() => setConfirming(true)}>Desconectar<span className="sr-only"> {name}</span></Button>
      <ConfirmDialog
        isOpen={confirming}
        onOpenChange={setConfirming}
        title={`Desconectar ${name}?`}
        description="Ninguém abre turno neste aparelho até alguém digitar o código da loja nele de novo. Os outros aparelhos continuam funcionando."
        confirmLabel="Desconectar aparelho"
        pending={pending}
        onConfirm={send}
      >
        <FormError state={state} title="Não foi possível desconectar" />
      </ConfirmDialog>
    </li>
  );
}

/** D159 — the devices released with the store code, each with a "Desconectar". */
export function StoreDevices({ devices, revoke }: { devices: readonly CounterDeviceView[]; revoke: Action }) {
  if (devices.length === 0) return <p className="text-body-md text-muted-foreground">Nenhum aparelho liberado no momento.</p>;
  return (
    <details className="w-full text-body-md">
      <summary className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-brand-text">
        <MonitorSmartphone aria-hidden className="size-4" />
        {devices.length === 1 ? "1 aparelho liberado" : `${devices.length} aparelhos liberados`}
      </summary>
      <ul className="flex flex-col divide-y divide-border">
        {devices.map((d) => (
          <DeviceRow key={d.deviceId} device={d} action={revoke} />
        ))}
      </ul>
    </details>
  );
}
