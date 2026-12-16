import { ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { requireActor } from "@/modules/identity";
import {
  ERASURE_KIND_LABEL,
  ErasureRequestForm,
  erasureActor,
  erasureDeps,
  MEMBER_STATUS_LABEL,
  RETENTION_BATCH,
  RetentionRun,
  retentionCandidates,
  type RetentionCandidate,
} from "@/modules/membership";
import { Alert } from "@/shared/ui/alert";
import { Card, CardHeader } from "@/shared/ui/card";
import { DataTable, type Column } from "@/shared/ui/data-table";
import { EmptyState } from "@/shared/ui/feedback";
import { formatDate, formatInteger } from "@/shared/ui/format";
import { PageHeader } from "@/shared/ui/navigation";
import { eraseMemberAction, runRetentionAction } from "../../actions";

export const metadata: Metadata = { title: "Retenção de dados" };

// Never the name or the CPF: school, code, kind and when the link ended (D100).
const columns: readonly Column<RetentionCandidate>[] = [
  { key: "code", header: "Código", hideOnCard: true, cell: (c) => <span className="tabular font-semibold">{c.memberCode}</span> },
  { key: "school", header: "Instituição", cell: (c) => c.schoolName },
  { key: "kind", header: "Tipo", cell: (c) => ERASURE_KIND_LABEL[c.kind] },
  { key: "status", header: "Fim do vínculo", cell: (c) => MEMBER_STATUS_LABEL[c.status] },
  { key: "closed", header: "Encerrado em", align: "right", cell: (c) => formatDate(c.closedAt) },
];

/** D56–D60, D100 — LGPD retention: cards 12 months past the end of the link, erased by hand. */
export default async function RetentionPage() {
  const actor = await requireActor("admin");
  const result = await retentionCandidates(erasureDeps(), erasureActor(actor));
  if (!result.success) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Retenção de dados" />
        <Alert tone="danger" title="Só o super admin vê esta tela">
          {result.error.message}
        </Alert>
      </div>
    );
  }
  const { total, rows } = result.data;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Retenção de dados"
        description="Cadastros guardados há mais de 12 meses depois do fim da matrícula ou do vínculo. O apagamento é manual e não tem volta."
      />
      <Card aria-labelledby="vencidos">
        <CardHeader
          id="vencidos"
          title={`Prazo vencido: ${formatInteger(total)}`}
          description={total > RETENTION_BATCH ? `Cada rodada apaga os ${formatInteger(RETENTION_BATCH)} mais antigos.` : "Os mais antigos primeiro."}
        />
        <div className="mt-4 flex flex-col gap-4">
          <RetentionRun count={Math.min(total, RETENTION_BATCH)} action={runRetentionAction} />
          <DataTable
            caption="Cadastros com o prazo de retenção vencido"
            columns={columns}
            rows={rows}
            rowKey={(c) => c.memberId}
            cardTitle={(c) => c.memberCode}
            empty={<EmptyState icon={<ShieldCheck />} title="Nenhum cadastro fora do prazo" reason="Quando um vínculo terminar há mais de 12 meses, o cadastro aparece aqui." />}
          />
          {rows.length < total ? <p className="text-body-md text-muted-foreground">Mostrando os {formatInteger(rows.length)} mais antigos de {formatInteger(total)}.</p> : null}
        </div>
      </Card>
      <Card aria-labelledby="pedido">
        <CardHeader
          id="pedido"
          title="Pedido do titular"
          description="A pessoa pediu para apagar os próprios dados (LGPD, art. 18). Vale para qualquer situação, até um cadastro ativo."
        />
        <div className="mt-4">
          <ErasureRequestForm action={eraseMemberAction} />
        </div>
      </Card>
    </div>
  );
}
