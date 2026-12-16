"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { Button } from "./button";
import { toast } from "./toast-store";

/** Reads the page's data from the server again, without a full reload: filters, open tabs and typed text stay. */
export function RefreshButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const asked = useRef(false);

  // The list often comes back identical: without this the press would look like it did nothing.
  useEffect(() => {
    if (pending || !asked.current) return;
    asked.current = false;
    toast.success("Página atualizada");
  }, [pending]);

  function refresh() {
    asked.current = true;
    startTransition(() => router.refresh());
  }

  return (
    <Button variant="secondary" loading={pending} onPress={refresh}>
      {pending ? null : <RefreshCw aria-hidden />}
      Atualizar
    </Button>
  );
}
