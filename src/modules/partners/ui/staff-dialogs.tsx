"use client";

import { KeyRound, Plus, UserRound } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { withSuccessToast } from "@/shared/ui/action-toast";
import { Button } from "@/shared/ui/button";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { MaskedField } from "@/shared/ui/masked-field";
import { Modal } from "@/shared/ui/modal";
import { SelectField } from "@/shared/ui/select-field";
import { TextField } from "@/shared/ui/text-field";
import { toast } from "@/shared/ui/toast-store";
import type { LocationView, StaffView } from "../application/read-models";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** Shared shell of the three attendant dialogs: a trigger, a modal and a form that closes on success. */
function useDialog(action: Action, success: string, controlled?: Controlled) {
  const [ownOpen, setOwnOpen] = useState(false);
  const open = controlled ? controlled.open : ownOpen;
  const setOpen = controlled ? controlled.onOpenChange : setOwnOpen;
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      setOpen(false);
      toast.success(success);
    }
    return result;
  }, null);
  const [, startTransition] = useTransition();
  return { open, setOpen, state, onSubmit: keepFormSubmit(submit, startTransition), pending, err: (field: string) => fieldErrors(state, field) };
}

/** Open state owned by the caller (a row menu), so the dialog renders no trigger of its own. */
export interface Controlled {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const NO_LOCATION = "";
const placeOptions = (locations: readonly LocationView[]) => [{ value: NO_LOCATION, label: "Todos os endereços" }, ...locations.map((l) => ({ value: l.id, label: l.label }))];

function Footer({ pending, onCancel, label }: { pending: boolean; onCancel: () => void; label: string }) {
  return (
    <div className="flex flex-wrap justify-end gap-2 pb-6">
      <Button variant="secondary" onPress={onCancel} isDisabled={pending}>Cancelar</Button>
      <Button type="submit" loading={pending}>{label}</Button>
    </div>
  );
}

/** US6.5 — a new attendant (name + 4-digit PIN) or the edit of name and address (the PIN has its own dialog). */
export function StaffDialog({ staff, locations, action }: { staff: StaffView | null; locations: readonly LocationView[]; action: Action }) {
  const d = useDialog(action, staff ? "Atendente salvo." : "Atendente cadastrado.");
  return (
    <>
      <Button variant={staff ? "secondary" : "primary"} size="sm" onPress={() => d.setOpen(true)}>
        {staff ? <>Editar<span className="sr-only"> {staff.displayName}</span></> : <><Plus aria-hidden /> Novo atendente</>}
      </Button>
      <Modal isOpen={d.open} onOpenChange={d.setOpen} title={staff ? "Editar atendente" : "Novo atendente"} description="Quem registra descontos no balcão se identifica com este PIN." icon={<UserRound />} tone="brand" dismissable={!d.pending}>
        <form onSubmit={d.onSubmit} className="flex flex-col gap-4">
          {staff ? <input type="hidden" name="staffId" value={staff.id} /> : null}
          <FormError state={d.state} />
          <TextField name="displayName" label="Nome" defaultValue={staff?.displayName ?? ""} errors={d.err("displayName")} />
          <SelectField name="locationId" label="Endereço" defaultValue={staff?.locationId ?? NO_LOCATION} options={placeOptions(locations)} errors={d.err("locationId")} />
          {staff ? null : <MaskedField mask="pin" name="pin" label="PIN de 4 números" description="Evite 1234 ou 1111. Depois, só você vê este PIN, em “Mostrar PIN”." autoComplete="off" errors={d.err("pin")} />}
          <Footer pending={d.pending} onCancel={() => d.setOpen(false)} label="Salvar" />
        </form>
      </Modal>
    </>
  );
}

/** Replaces a PIN that leaked, or one set before PINs could be shown again (D169). */
export function PinDialog({ staff, action, controlled }: { staff: StaffView; action: Action; controlled: Controlled }) {
  const d = useDialog(action, "PIN trocado.", controlled);
  return (
    <Modal isOpen={d.open} onOpenChange={d.setOpen} title="Trocar o PIN" description={staff.displayName} icon={<KeyRound />} tone="brand" dismissable={!d.pending}>
      <form onSubmit={d.onSubmit} className="flex flex-col gap-4">
        <input type="hidden" name="staffId" value={staff.id} />
        <FormError state={d.state} />
        <MaskedField mask="pin" name="pin" label="Novo PIN de 4 números" autoComplete="off" errors={d.err("pin")} />
        <Footer pending={d.pending} onCancel={() => d.setOpen(false)} label="Trocar PIN" />
      </form>
    </Modal>
  );
}

/**
 * Suspend or reactivate, driven from a row menu. Suspended, never deleted: the history of
 * validations keeps the name. Suspending asks for confirmation; reactivating is immediate.
 */
export function useStaffStatus({ staff, action, controlled }: { staff: StaffView; action: Action; controlled: Controlled }) {
  const suspending = staff.status === "active";
  const confirming = controlled.open;
  const [, startTransition] = useTransition();
  const [state, submit, pending] = useActionState(
    withSuccessToast(async (previous: FormState, data: FormData) => {
      const result = await action(previous, data);
      if (result?.success) controlled.onOpenChange(false);
      // Outside the confirmation there is no place for the error to sit: it goes to a toast.
      else if (result && !confirming) toast.error(result.error.message);
      return result;
    }, suspending ? "Atendente suspenso." : "Atendente reativado."),
    null,
  );
  const failure = state && !state.success ? <p role="alert" className="text-label-sm text-denied">{state.error.message}</p> : null;
  const send = () => {
    const data = new FormData();
    data.set("staffId", staff.id);
    data.set("status", suspending ? "suspended" : "active");
    startTransition(() => submit(data));
  };
  return { send, suspending, pending, node: (
    <ConfirmDialog
      isOpen={confirming}
      onOpenChange={controlled.onOpenChange}
      title={`Suspender ${staff.displayName}?`}
      description="O atendente deixa de entrar no balcão e não registra mais descontos até ser reativado. O histórico de registros continua com o nome dele."
      confirmLabel="Suspender atendente"
      pending={pending}
      onConfirm={send}
    >
      {failure}
    </ConfirmDialog>
  ) };
}
