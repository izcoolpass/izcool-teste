"use client";

import { useState, useTransition } from "react";
import { Card, CardHeader } from "@/shared/ui/card";
import { Switch } from "@/shared/ui/switch";
import { toast } from "@/shared/ui/toast-store";
import { setOfflineCounterAction } from "./offline-actions";

/** D156 — "Modo offline do balcão": the super admin's switch, applied at once (audited in SQL). */
export function OfflineCounterToggle({ partnerId, enabled }: { partnerId: string; enabled: boolean }) {
  const [value, setValue] = useState(enabled);
  const [pending, startTransition] = useTransition();

  function change(next: boolean) {
    startTransition(async () => {
      const result = await setOfflineCounterAction(partnerId, next);
      if (result.success) {
        setValue(result.data.enabled);
        toast.success(result.data.enabled ? "Modo offline ligado." : "Modo offline desligado.");
      } else {
        toast.error(result.error.message);
      }
    });
  }

  return (
    <Card aria-labelledby="offline">
      <CardHeader id="offline" title="Modo offline do balcão" description="O balcão continua funcionando sem internet por até 24 h, só com o código da carteirinha; os usos ficam pendentes até a internet voltar." />
      <Switch isSelected={value} isDisabled={pending} onChange={change}>{value ? "Ligado" : "Desligado"}</Switch>
    </Card>
  );
}
