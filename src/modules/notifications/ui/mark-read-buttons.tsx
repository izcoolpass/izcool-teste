"use client";

import { useTransition } from "react";
import { Button } from "@/shared/ui/button";
import type { FormState } from "@/shared/ui/form-status";
import { toast } from "@/shared/ui/toast-store";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

function useMark(action: Action, done: string) {
  const [pending, start] = useTransition();
  const mark = (id: string | null) =>
    start(async () => {
      const data = new FormData();
      if (id) data.set("id", id);
      const result = await action(null, data);
      if (result?.success) toast.success(done);
      else toast.error(result && !result.success ? result.error.message : "Não foi possível marcar como lida.");
    });
  return { pending, mark };
}

/** "Marcar como lida" on one notice. Opening the inbox never marks anything. */
export function MarkReadButton({ id, title, action }: { id: string; title: string; action: Action }) {
  const { pending, mark } = useMark(action, "Aviso marcado como lido.");
  return (
    <Button variant="outline" loading={pending} onPress={() => mark(id)} aria-label={`Marcar como lida: ${title}`}>
      Marcar como lida
    </Button>
  );
}

export function MarkAllReadButton({ action }: { action: Action }) {
  const { pending, mark } = useMark(action, "Todos os avisos foram marcados como lidos.");
  return (
    <Button variant="secondary" loading={pending} onPress={() => mark(null)}>
      Marcar todas como lidas
    </Button>
  );
}
