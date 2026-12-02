import { Hourglass } from "lucide-react";
import type { OfflineOffer } from "../application/offline";
import type { PendingUse } from "./offline-logic";

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/** The uses registered without internet that the server has not decided yet. */
export function OfflinePendingList({ pending, offers }: { pending: readonly PendingUse[]; offers: readonly OfflineOffer[] }) {
  if (pending.length === 0) return null;
  return (
    <section aria-labelledby="offline-pending" className="flex flex-col gap-2">
      <h2 id="offline-pending" className="text-title-md">Aguardando a internet</h2>
      <ul className="flex flex-col divide-y divide-border rounded-card bg-card ring-1 ring-card-ring">
        {pending.map((p) => (
          <li key={p.clientId} className="flex items-center gap-3 p-3 text-body-md">
            <Hourglass aria-hidden className="size-4 shrink-0 text-warning" />
            <span className="tabular font-semibold">{p.code}</span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{offers.find((o) => o.benefitId === p.benefitId)?.title ?? "Benefício"}</span>
            <span className="tabular text-muted-foreground">{hhmm(p.at)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
