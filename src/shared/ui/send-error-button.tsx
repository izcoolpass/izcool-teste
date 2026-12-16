"use client";

import { Send } from "lucide-react";
import { useState } from "react";
import { APP_VERSION } from "@/shared/config/version";
import type { ErrorCode } from "@/shared/kernel/errors";
import type { Result } from "@/shared/kernel/result";
import { Button } from "./button";
import { toast } from "./toast-store";

/** D164 — tells support about this error: the page, the title on screen and the codes. Nothing the person typed goes along. */
export function SendErrorButton({ code, title, digest }: { code: ErrorCode; title: string; digest?: string | undefined }) {
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const send = async () => {
    setStatus("sending");
    try {
      const response = await fetch("/api/error-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, title: title.slice(0, 150), digest: digest ?? null, path: window.location.pathname, version: APP_VERSION }),
      });
      const result = (await response.json()) as Result<unknown>;
      if (!result.success) throw new Error(result.error.code);
      setStatus("sent");
      toast.success("Erro enviado ao suporte.");
    } catch {
      setStatus("idle");
      toast.error("Não foi possível enviar ao suporte.", { description: "Tente de novo em alguns minutos." });
    }
  };
  return (
    <div className="flex flex-col items-start gap-1">
      <Button variant="secondary" size="sm" onPress={send} loading={status === "sending"} isDisabled={status === "sent"}>
        <Send aria-hidden />
        {status === "sent" ? "Enviado ao suporte" : "Enviar ao suporte"}
      </Button>
      <p className="text-label-sm">Vão a página, o erro, o código, a versão e a sua conta. O que você digitou não é enviado.</p>
    </div>
  );
}
