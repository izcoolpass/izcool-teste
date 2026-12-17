import { Badge } from "@/shared/ui/badge";
import { formatInteger } from "@/shared/ui/format";

/** An e-mail never widens its cell: it breaks inside a capped box, on the 390 px card and on the table. */
const EMAIL = "inline-block min-w-0 max-w-64 break-all text-body-md";

export const invitesText = (n: number): string => (n === 1 ? "1 convite pendente" : `${formatInteger(n)} convites pendentes`);

/** D181 - who administers the network: the first two e-mails and "+N", pending invites, or a warning when nobody does. */
export function AdminsCell({ emails, pendingInvites }: { emails: readonly string[]; pendingInvites: number }) {
  return (
    <span className="flex min-w-0 flex-col items-start gap-1 text-left @max-[600px]:items-end @max-[600px]:text-right">
      {emails.length === 0 ? <Badge tone="warning">Sem administrador</Badge> : null}
      {emails.slice(0, 2).map((email) => (
        <span key={email} className={EMAIL}>{email}</span>
      ))}
      {emails.length > 2 ? <span className="text-body-md text-muted-foreground">+{formatInteger(emails.length - 2)}</span> : null}
      {pendingInvites > 0 ? <span className="text-body-md text-muted-foreground">{invitesText(pendingInvites)}</span> : null}
    </span>
  );
}

/** "460 de 500": active cards against the sum of the units' limits. */
export function MembersCell({ members, memberLimit }: { members: number; memberLimit: number }) {
  return <span className="tabular">{formatInteger(members)} de {formatInteger(memberLimit)}</span>;
}

/** Icon + text, never colour alone. */
export function ProblemsCell({ units }: { units: number }) {
  if (units === 0) return <Badge tone="success">Nenhuma</Badge>;
  return <Badge tone="warning">{units === 1 ? "1 unidade" : `${formatInteger(units)} unidades`}</Badge>;
}
