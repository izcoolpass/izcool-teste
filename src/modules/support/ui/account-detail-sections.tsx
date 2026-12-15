import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { kindLabel, SEVERITY_LABEL, type Severity } from "@/modules/security";
import { Badge, STATUS_LABEL, type BadgeTone } from "@/shared/ui/badge";
import { Card, CardHeader } from "@/shared/ui/card";
import type { AccountDetail } from "../application/ports";
import { AUDIT_ACTION_LABEL, ROLE_LABEL } from "../domain/support";
import { AccountStatusBadge, formatWhen } from "./account-views";

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-label-sm text-muted-foreground">{label}</dt>
      <dd className="text-body-md break-words">{children}</dd>
    </div>
  );
}

export function AccountFacts({ account }: { account: AccountDetail }) {
  return (
    <Card aria-labelledby="facts-title">
      <CardHeader id="facts-title" title="Conta" action={<AccountStatusBadge status={account.status} />} />
      <dl className="grid gap-4 sm:grid-cols-2">
        <Fact label="E-mail de entrada">{account.email}</Fact>
        <Fact label="Criada em">{formatWhen(account.createdAt)}</Fact>
        <Fact label="Último acesso">{formatWhen(account.lastSignInAt)}</Fact>
        <Fact label="E-mail trocado pela pessoa em">{formatWhen(account.emailChangedAt)}</Fact>
        <Fact label="Sessões abertas">{account.activeSessions}</Fact>
      </dl>
    </Card>
  );
}

function cardStatus(status: string): { label: string; tone: BadgeTone } {
  return (STATUS_LABEL as Record<string, { label: string; tone: BadgeTone }>)[status] ?? { label: status, tone: "neutral" };
}

function SeverityTag({ severity }: { severity: string }) {
  const entry = SEVERITY_LABEL[severity as Severity] ?? SEVERITY_LABEL.info;
  return <Badge tone={entry.tone}>{entry.label}</Badge>;
}

export function AccountProfiles({ account }: { account: AccountDetail }) {
  return (
    <Card aria-labelledby="profiles-title">
      <CardHeader id="profiles-title" title="Perfis e carteirinhas" />
      <ul className="flex flex-col divide-y divide-border">
        {account.roles.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>
              <span className="font-semibold">{ROLE_LABEL[r.role] ?? r.role}</span>
              {r.scopeName ? <span className="text-muted-foreground"> · {r.scopeName}</span> : null}
            </span>
            <Badge tone={r.status === "active" ? "success" : "neutral"}>{r.status === "active" ? "Ativo" : "Inativo"}</Badge>
          </li>
        ))}
        {account.cards.map((c) => {
          const s = cardStatus(c.status);
          return (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                <span className="font-semibold">Carteirinha {c.memberCode}</span>
                <span className="text-muted-foreground"> · {c.schoolName}</span>
              </span>
              <Badge tone={s.tone}>{s.label}</Badge>
            </li>
          );
        })}
      </ul>
      {account.roles.length + account.cards.length === 0 ? <p className="text-body-md text-muted-foreground">Esta conta ainda não tem perfil nem carteirinha.</p> : null}
    </Card>
  );
}

export function AccountActivity({ account }: { account: AccountDetail }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card aria-labelledby="events-title">
        <CardHeader id="events-title" title="Eventos de segurança" description="Os 20 mais recentes desta conta." />
        {account.securityEvents.length === 0 ? <p className="text-body-md text-muted-foreground">Nenhum evento registrado.</p> : null}
        <ul className="flex flex-col divide-y divide-border">
          {account.securityEvents.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0">
                <Link href={`/admin/seguranca/${e.id}` as Route} className="font-semibold break-words text-brand-text hover:underline">
                  {kindLabel(e.kind)}
                </Link>
                <span className="block text-label-sm text-muted-foreground">
                  {formatWhen(e.at)}
                  {e.path ? ` · ${e.path}` : ""}
                </span>
              </span>
              <SeverityTag severity={e.severity} />
            </li>
          ))}
        </ul>
      </Card>
      <Card aria-labelledby="audit-title">
        <CardHeader id="audit-title" title="Auditoria" description="Os 20 registros mais recentes sobre esta conta ou feitos por ela." />
        {account.auditEntries.length === 0 ? <p className="text-body-md text-muted-foreground">Nenhum registro.</p> : null}
        <ul className="flex flex-col divide-y divide-border">
          {account.auditEntries.map((a) => (
            <li key={a.id} className="py-2">
              <span className="font-semibold">{AUDIT_ACTION_LABEL[a.action] ?? a.action}</span>
              <span className="block text-label-sm text-muted-foreground">
                {formatWhen(a.at)} · {a.asActor ? "feito por esta conta" : `por ${a.actorName ?? "sistema"}`}
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
