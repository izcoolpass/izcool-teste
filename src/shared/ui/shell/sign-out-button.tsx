"use client";

import { LogOut } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "../button";
import { cn } from "../cn";
import { ConfirmDialog } from "../confirm-dialog";
import { RailTooltip, useRailCollapsed } from "./rail";

/** "Sair" in the account footer: danger-coloured, and asks first (the action redirects to the login page). */
export function SignOutButton({ action }: { action: () => Promise<unknown> }) {
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const rail = useRailCollapsed();
  const button = (
    <Button variant="danger-ghost" size="sm" block onPress={() => setConfirming(true)} className={cn("justify-start gap-2 px-3 font-sans text-sm", rail && "h-11 justify-center px-0")}>
      <LogOut aria-hidden />
      <span className={rail ? "sr-only" : undefined}>Sair</span>
    </Button>
  );
  return (
    <>
      {rail ? <RailTooltip label="Sair">{button}</RailTooltip> : button}
      <ConfirmDialog
        isOpen={confirming}
        onOpenChange={setConfirming}
        title="Sair da conta?"
        description="Você volta para a tela de entrada e precisa da senha para entrar de novo."
        confirmLabel="Sair"
        cancelLabel="Cancelar"
        pending={pending}
        onConfirm={() => startTransition(async () => { await action(); })}
      />
    </>
  );
}
