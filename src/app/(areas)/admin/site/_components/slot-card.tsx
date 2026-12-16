"use client";

import { ImageUp, Undo2 } from "lucide-react";
import { useActionState } from "react";
import { Form } from "react-aria-components";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card, CardHeader } from "@/shared/ui/card";
import { DropZone } from "@/shared/ui/drop-zone";
import { withSuccessToast } from "@/shared/ui/action-toast";
import { fieldErrors, FormError } from "@/shared/ui/form-status";
import { resetIconAction, uploadIconAction } from "../icon-actions";

export interface SlotCardProps {
  slot: string;
  label: string;
  address: string;
  /** Icon URLs with the upload id, so the preview is never a stale copy. */
  small: string;
  large: string;
  custom: boolean;
}

const upload = withSuccessToast(uploadIconAction, "Ícone salvo.");
const reset = withSuccessToast(resetIconAction, "Voltou ao ícone padrão.");

/** One address slot: the icon in use (32 and 192 px), an upload and "Voltar ao padrão". The server checks and re-encodes the file. */
export function SlotCard({ slot, label, address, small, large, custom }: SlotCardProps) {
  const [sent, send, sending] = useActionState(upload, null);
  const [removed, drop, dropping] = useActionState(reset, null);
  const problem = fieldErrors(sent, "icon");
  const id = `icon-${slot}`;
  return (
    <Card aria-labelledby={`${id}-title`}>
      <CardHeader id={`${id}-title`} title={label} description={address} action={custom ? <Badge tone="info">Enviado</Badge> : <Badge tone="neutral">Padrão</Badge>} />
      <div className="flex items-end gap-4">
        {/* eslint-disable @next/next/no-img-element -- previews of files the server already re-encoded; the optimizer would cache them */}
        <img src={small} alt={`Ícone ${label}, 32 pixels`} width={32} height={32} className="size-8 rounded-sm ring-1 ring-border" />
        <img src={large} alt={`Ícone ${label}, 192 pixels`} width={96} height={96} className="size-24 rounded-card ring-1 ring-border" />
        {/* eslint-enable @next/next/no-img-element */}
      </div>
      <Form action={send} className="flex flex-col gap-2">
        <input type="hidden" name="slot" value={slot} />
        <DropZone name="icon" accept={["image/png", "image/jpeg", "image/webp", ".png", ".jpg", ".jpeg", ".webp"]} maxBytes={2 * 1024 * 1024}
          title="Escolher imagem" hint="ou arraste aqui · quadrada, mínimo 512 × 512 px, até 2 MB" errors={problem} />
        <div className="flex justify-end">
          <Button type="submit" variant="secondary" loading={sending}>
            <ImageUp aria-hidden />
            {custom ? "Trocar ícone" : "Enviar ícone"}
          </Button>
        </div>
      </Form>
      {custom ? (
        <Form action={drop}>
          <input type="hidden" name="slot" value={slot} />
          <Button type="submit" variant="outline" loading={dropping}>
            <Undo2 aria-hidden />
            Voltar ao padrão
          </Button>
        </Form>
      ) : null}
      <FormError state={sent} title="Não foi possível enviar o ícone" />
      <FormError state={removed} title="Não foi possível voltar ao padrão" />
    </Card>
  );
}
