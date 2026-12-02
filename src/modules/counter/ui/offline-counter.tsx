"use client";

import { CloudUpload } from "lucide-react";
import type { ReactNode } from "react";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { OfflinePanel } from "./offline-panel";
import { type SnapshotAction, type SyncAction, useOfflineCounter } from "./use-offline-counter";

/**
 * D156 — wraps the counter page. Online it is invisible (it keeps the offline list fresh, and syncs what is pending);
 * offline with a list it takes the counter's place; offline without one the counter's own "sem conexão" stays.
 * The children are hidden, not unmounted, so a lookup in progress survives a blip of the connection.
 */
export function OfflineCounter({ code, live, snapshotAction, syncAction, children }: { code: string; live: boolean; snapshotAction: SnapshotAction; syncAction: SyncAction; children?: ReactNode }) {
  const o = useOfflineCounter({ code, live, snapshotAction, syncAction });
  const showPanel = o.offline && o.snapshot !== null;
  return (
    <>
      {showPanel && o.snapshot ? <OfflinePanel snapshot={o.snapshot} pending={o.pending} now={o.now} onRegister={o.register} /> : null}
      {!showPanel && (o.summary || o.pending.length > 0) ? (
        <div className="mx-auto flex w-full max-w-md flex-col gap-3 px-4 pt-4">
          {o.summary ? (
            <Alert tone="info" title="Usos offline enviados" action={<Button size="sm" variant="secondary" onPress={o.dismissSummary}>Entendi</Button>}>{o.summary}</Alert>
          ) : null}
          {o.pending.length > 0 ? (
            <Alert tone="warning" title={`${o.pending.length} ${o.pending.length === 1 ? "uso offline aguarda" : "usos offline aguardam"} o envio`} action={<Button size="sm" variant="secondary" loading={o.syncing} isDisabled={o.offline} onPress={() => void o.syncNow()}><CloudUpload aria-hidden />Sincronizar agora</Button>} />
          ) : null}
        </div>
      ) : null}
      <div hidden={showPanel}>{children}</div>
    </>
  );
}
