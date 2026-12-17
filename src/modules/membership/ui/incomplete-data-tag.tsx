"use client";

import { useState } from "react";
import { Button } from "@/shared/ui/button";
import { Badge } from "@/shared/ui/badge";
import { Tooltip } from "@/shared/ui/tooltip";
import { missingLinkDataMessage } from "../domain/missing-data";

/**
 * "Dados incompletos": hover and keyboard focus show the explanation in a tooltip; a press toggles the
 * same text inline, because touch has no hover.
 */
export function IncompleteDataTag({ missing }: { missing: string[] }) {
  const [open, setOpen] = useState(false);
  if (missing.length === 0) return null;
  const text = missingLinkDataMessage(missing);
  return (
    <div className="flex flex-col items-start gap-2">
      <Tooltip content={text} isDisabled={open}>
        <Button variant="ghost" size="sm" onPress={() => setOpen((v) => !v)} aria-expanded={open} className="h-11 min-w-11">
          <Badge tone="warning">Dados incompletos</Badge>
        </Button>
      </Tooltip>
      {open ? <p className="text-body-md text-muted-foreground">{text}</p> : null}
    </div>
  );
}
