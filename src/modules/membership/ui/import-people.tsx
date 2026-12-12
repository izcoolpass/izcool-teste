import type { ImportPerson, ImportSummary } from "../application/imports";
import type { RegistrableKind } from "../domain/member";
import { ImportSection } from "./import-section";
import { PagedTable } from "./paged-table";

const n = (v: number) => v.toLocaleString("pt-BR");

function Changes({ person }: { person: ImportPerson }) {
  if (person.changes.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <ul className="flex flex-col gap-0.5">
      {person.changes.map((c) => (
        <li key={c.label}>{c.from === null && c.to === null ? `${c.label} atualizado` : `${c.label}: ${c.from ?? "—"} → ${c.to ?? "—"}`}</li>
      ))}
    </ul>
  );
}

interface ListProps {
  people: ImportPerson[];
  total: number;
  title: string;
  caption: string;
  kind: RegistrableKind;
  showChanges: boolean;
}

/** Masked addresses only: the full e-mail of a guardian never reaches the browser. */
function Guardians({ person }: { person: ImportPerson }) {
  if (person.guardians.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <ul className="flex flex-col gap-0.5">
      {person.guardians.map((g) => <li key={g} className="tabular">{g}</li>)}
    </ul>
  );
}

function PeopleList({ people, total, title, caption, kind, showChanges }: ListProps) {
  if (total === 0) return null;
  const hasGuardians = people.some((p) => p.guardians.length > 0);
  return (
    <ImportSection title={title} count={total}>
      <PagedTable
        caption={caption}
        columns={[
          { key: "name", header: "Nome", hideOnCard: true, cell: (p) => <span className="font-semibold">{p.name}</span> },
          { key: "cpf", header: "CPF", cell: (p) => <span className="tabular">{p.cpf}</span> },
          { key: "group", header: kind === "student" ? "Turma e curso" : "Cargo e setor", cell: (p) => p.group ?? "—" },
          ...(hasGuardians ? [{ key: "guardians", header: "Responsáveis", cell: (p: ImportPerson) => <Guardians person={p} /> }] : []),
          ...(showChanges ? [{ key: "changes", header: "O que muda", cell: (p: ImportPerson) => <Changes person={p} /> }] : []),
        ]}
        rows={people}
        rowKey={(p) => String(p.line)}
        cardTitle={(p) => p.name}
      />
      {total > people.length ? <p className="text-label-sm text-muted-foreground">Mostrando os primeiros {n(people.length)} de {n(total)}.</p> : null}
    </ImportSection>
  );
}

/** Who the import creates and who it updates (with old → new), each in a collapsed block. */
export function ImportPeople({ summary, kind }: { summary: ImportSummary; kind: RegistrableKind }) {
  return (
    <>
      <PeopleList people={summary.createdList} total={summary.created} kind={kind} showChanges={false} caption="Cadastros novos" title="Cadastros que serão criados" />
      <PeopleList people={summary.updatedList} total={summary.updated} kind={kind} showChanges caption="Cadastros atualizados" title="Cadastros que serão atualizados" />
    </>
  );
}
