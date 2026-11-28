"use client";

import { Copy } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { toast } from "@/shared/ui/toast-store";

/** Copies `text` to the clipboard and says so; when the browser refuses, it says that too (the text is selectable on screen). */
export function CopyButton({ text, label, done }: { text: string; label: string; done: string }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(done);
    } catch {
      toast.error("Não foi possível copiar. Selecione o texto e copie à mão.");
    }
  }
  return (
    <Button variant="secondary" onPress={copy}>
      <Copy aria-hidden />
      {label}
    </Button>
  );
}
