"use client";

import { Send } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { Modal } from "@/shared/ui/modal";
import { formatIsoDay, publishSummary } from "./publish-summary";

export interface PublishDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  effectiveOn: string;
  today: string;
  requiresReacceptance: boolean;
  firstVersion: boolean;
  pending: boolean;
  onConfirm: () => void;
}

/** The in-page confirmation before a version goes live: what happens, when, and who must accept again. */
export function PublishDialog({ isOpen, onOpenChange, title, effectiveOn, today, requiresReacceptance, firstVersion, pending, onConfirm }: PublishDialogProps) {
  const summary = publishSummary({ effectiveOn: effectiveOn || today, today, requiresReacceptance, firstVersion });
  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      tone="brand"
      icon={<Send />}
      title={`Publicar “${title.trim() || "documento"}”?`}
      description="Depois de publicada, uma versão não pode ser editada."
      dismissable={!pending}
      footer={
        <>
          <Button variant="outline" autoFocus onPress={() => onOpenChange(false)} isDisabled={pending}>
            Voltar
          </Button>
          <Button variant="primary" loading={pending} onPress={onConfirm}>
            Publicar
          </Button>
        </>
      }
    >
      <ul className="flex flex-col gap-2 text-body-md">
        <li>
          <strong>Vigente a partir de:</strong> {formatIsoDay(effectiveOn || today)}. {summary.when}
        </li>
        <li>
          <strong>Novo aceite:</strong> {summary.reacceptance}
        </li>
      </ul>
    </Modal>
  );
}
