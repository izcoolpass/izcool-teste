"use client";

import { Ban, ClipboardList } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { formatBrl } from "@/shared/domain/money";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/feedback";
import { formatDateTimeShort } from "@/shared/ui/format";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { Modal } from "@/shared/ui/modal";
import { TextareaField } from "@/shared/ui/textarea-field";
import { toast } from "@/shared/ui/toast-store";
import type { RecentUse } from "../application/ports";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** US8.5 / D147 — "Cancelar" with a required reason; used by the counter list and the owner's history. */
export function CancelUseButton({ id, action, label }: { id: string; action: Action; label: string }) {
  const [open, setOpen] = useState(false);
  const [, startTransition] = useTransition();
  const [state, run, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      setOpen(false);
      toast.success("Uso cancelado.");
    }
    return result;
  }, null);
  return (
    <>
      <Button variant="danger-ghost" size="sm" onPress={() => setOpen(true)}>Cancelar<span className="sr-only"> uso {label}</span></Button>
      <Modal isOpen={open} onOpenChange={setOpen} title="Cancelar este uso?" description="A economia sai do total e o uso volta para o limite da pessoa." icon={<Ban />} dismissable={!pending}>
        <form onSubmit={keepFormSubmit(run, startTransition)} className="flex flex-col gap-4">
          <input type="hidden" name="redemptionId" value={id} />
          <FormError state={state} />
          <TextareaField name="reason" label="Motivo" rows={2} maxLength={280} errors={fieldErrors(state, "reason")} description="Mínimo 3 caracteres. Por exemplo: o cliente desistiu da compra." />
          <div className="flex flex-wrap justify-end gap-2 pb-6">
            <Button variant="secondary" onPress={() => setOpen(false)} isDisabled={pending}>Voltar</Button>
            <Button type="submit" variant="danger" loading={pending}>Cancelar uso</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

/**
 * US8.5 — the attendant's own registrations of the last 24 hours. No name and no CPF: the code is enough.
 * Times show in the school's zone that came with each use; `defaultTimeZone` (the env default, passed by the server) covers a use whose school is gone.
 */
export function RecentList({ uses, cancelAction, defaultTimeZone }: { uses: readonly RecentUse[]; cancelAction: Action; defaultTimeZone: string }) {
  if (uses.length === 0) return <EmptyState icon={<ClipboardList />} title="Nenhum registro nas últimas 24 horas" reason="Os usos que você registrar aparecem aqui, e dá para cancelar o que foi registrado por engano." />;
  return (
    <ul className="flex flex-col divide-y divide-border rounded-card bg-card ring-1 ring-card-ring">
      {uses.map((u) => (
        <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <p className="font-semibold">{u.benefitTitle}</p>
            <p className="tabular text-body-md text-muted-foreground">{formatDateTimeShort(u.createdAt, u.timeZone ?? defaultTimeZone)} · {u.memberCode ?? "sem código"} · {formatBrl(u.savedCents)}</p>
          </div>
          <div className="flex items-center gap-2">
            {u.courtesy ? <Badge tone="info">Cortesia</Badge> : null}
            {u.status === "cancelled" ? <Badge tone="neutral">Cancelado</Badge> : u.cancellable ? <CancelUseButton id={u.id} action={cancelAction} label={`${u.memberCode ?? "sem código"} às ${formatDateTimeShort(u.createdAt, u.timeZone ?? defaultTimeZone)}`} /> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
