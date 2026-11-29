"use client";

import { MapPin, Plus } from "lucide-react";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { UF } from "@/shared/domain/geo";
import { Button } from "@/shared/ui/button";
import { FormError, fieldErrors, type FormState } from "@/shared/ui/form-status";
import { keepFormSubmit } from "@/shared/ui/keep-form";
import { MaskedField } from "@/shared/ui/masked-field";
import { Modal } from "@/shared/ui/modal";
import { SelectField } from "@/shared/ui/select-field";
import { Switch } from "@/shared/ui/switch";
import { TextField } from "@/shared/ui/text-field";
import { toast } from "@/shared/ui/toast-store";
import type { LocationView } from "../application/read-models";
import { FormSection } from "./form-section";
import { HoursEditor } from "./hours-editor";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** US6.4 — add or edit an address with its opening hours. The first address is the primary one. */
export function LocationDialog({ location, action, first }: { location: LocationView | null; action: Action; first?: boolean }) {
  const [open, setOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, submit, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result?.success) {
      setOpen(false);
      toast.success(location ? "Endereço salvo." : "Endereço adicionado.");
    }
    return result;
  }, null);
  const [, startTransition] = useTransition();
  const err = (field: string) => fieldErrors(state, field);
  const invalid = Boolean(state && !state.success && state.error.fields && Object.keys(state.error.fields).length > 0);

  // The dialog scrolls: after a refused save, take the person to the first field that needs attention.
  useEffect(() => {
    if (invalid) formRef.current?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus();
  }, [state, invalid]);

  return (
    <>
      <Button variant={location ? "secondary" : "primary"} size="sm" aria-label={location ? `Editar ${location.label}` : undefined} onPress={() => setOpen(true)}>
        {location ? "Editar" : <><Plus aria-hidden /> Novo endereço</>}
      </Button>
      <Modal
        isOpen={open}
        onOpenChange={setOpen}
        title={location ? "Editar endereço" : "Novo endereço"}
        description="O endereço e os horários aparecem no catálogo."
        icon={<MapPin />}
        tone="brand"
        size="lg"
        dismissable={!pending}
        footer={
          <>
            {invalid ? <p role="alert" className="min-w-0 flex-1 text-label-md text-denied">Revise os campos em vermelho.</p> : null}
            <Button variant="secondary" onPress={() => setOpen(false)} isDisabled={pending}>Cancelar</Button>
            <Button type="submit" form="location-form" loading={pending}>Salvar</Button>
          </>
        }
      >
        <form id="location-form" ref={formRef} onSubmit={keepFormSubmit(submit, startTransition)} className="flex flex-col gap-5">
          {location ? <input type="hidden" name="locationId" value={location.id} /> : null}
          <FormError state={state} />
          <FormSection title="Identificação" help="Como a loja chama este endereço.">
            <TextField name="label" label="Nome do endereço" placeholder="Unidade Centro" defaultValue={location?.label ?? ""} errors={err("label")} />
            {first || location?.isPrimary ? null : <Switch name="isPrimary">Endereço principal</Switch>}
          </FormSection>
          <FormSection title="Endereço" help="É o que aparece no catálogo para chegar até a loja.">
            <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
              <TextField name="address" label="Rua ou avenida" defaultValue={location?.address ?? ""} errors={err("address")} />
              <TextField name="streetNumber" label="Número" description="S/N se não houver." defaultValue={location?.streetNumber ?? ""} errors={err("streetNumber")} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField name="neighborhood" label="Bairro" defaultValue={location?.neighborhood ?? ""} errors={err("neighborhood")} />
              <TextField name="complement" label="Complemento" optional placeholder="Sala 2, loja B" defaultValue={location?.complement ?? ""} errors={err("complement")} />
            </div>
            <div className="grid gap-4 sm:grid-cols-[1fr_6rem_10rem]">
              <TextField name="city" label="Cidade" defaultValue={location?.city ?? ""} errors={err("city")} />
              <SelectField name="state" label="UF" placeholder="UF" defaultValue={location?.state} options={UF.map((u) => ({ value: u, label: u }))} errors={err("state")} />
              <MaskedField mask="cep" name="postalCode" label="CEP" optional defaultValue={location?.postalCode ?? ""} errors={err("postalCode")} />
            </div>
          </FormSection>
          <FormSection title="Horário de funcionamento" help="Informe quando a loja abre e fecha em cada dia.">
            <HoursEditor initial={location?.openingHours ?? {}} errors={err} />
          </FormSection>
        </form>
      </Modal>
    </>
  );
}
