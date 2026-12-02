import { WifiOff } from "lucide-react";
import { Badge } from "@/shared/ui/badge";
import { USE_STATUS_LABEL, type UseStatus } from "../domain/types";

/** Colour, icon and text: a use that stood, one that was cancelled or refused at sync; a courtesy and an offline registration get their own tags (D156). */
export function UseStatusBadge({ status, courtesy = false, offline = false, reason = null }: { status: UseStatus; courtesy?: boolean; offline?: boolean; reason?: string | null }) {
  return (
    <span className="flex flex-col items-start gap-1">
      <span className="flex flex-wrap items-center gap-1.5">
        <Badge tone={status === "approved" ? "success" : "danger"}>{USE_STATUS_LABEL[status]}</Badge>
        {offline && status !== "offline_invalidated" ? <Badge tone="neutral" icon={<WifiOff aria-hidden />}>Offline</Badge> : null}
        {courtesy ? <Badge tone="info">Cortesia</Badge> : null}
      </span>
      {reason ? <span className="text-label-sm text-muted-foreground">{reason}</span> : null}
    </span>
  );
}
