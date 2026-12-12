import { partnershipStatusNote } from "./partnership-copy";

/** D142 — since when a parceria is paused or ended, and why; nothing for other statuses. */
export function StatusNote({ status, since, reason }: { status: string; since: string | null; reason: string | null }) {
  const note = partnershipStatusNote(status, since, reason);
  return note ? <p className="text-body-md break-words text-muted-foreground">{note}</p> : null;
}
