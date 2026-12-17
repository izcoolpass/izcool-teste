import { Download } from "lucide-react";
import type { ClientTerms } from "@/shared/domain/client-terms";
import { Card } from "@/shared/ui/card";
import { DropZone } from "@/shared/ui/drop-zone";
import { Radio, RadioGroup } from "@/shared/ui/radio";
import { Switch } from "@/shared/ui/switch";
import { MAX_IMPORT_BYTES } from "../domain/csv";
import type { RegistrableKind } from "../domain/member";

interface FileCardProps {
  kind: RegistrableKind;
  terms: ClientTerms;
  templateHref: string;
  mode: string;
  onMode: (mode: string) => void;
  updateSuspended: boolean;
  onUpdateSuspended: (on: boolean) => void;
  onFile: (file: File | null) => void;
  /** The server refused the file: its reason shows under the drop zone (a field-only refusal has no card). */
  fileErrors?: string[] | undefined;
}

/** US3.3 step 1 "Arquivo": how to import and the CSV itself. */
export function ImportFileCard({ kind, terms: t, templateHref, mode, onMode, updateSuspended, onUpdateSuspended, onFile, fileErrors }: FileCardProps) {
  return (
    <Card>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-[60ch] text-body-md text-muted-foreground">
            Salve a planilha como CSV. Células vazias não apagam dados que já existem. O CPF de cada linha identifica a pessoa.
          </p>
          <a href={templateHref} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-brand-text" download>
            <Download aria-hidden className="size-4" />
            Baixar modelo
          </a>
        </div>
        {kind === "student" ? (
          <RadioGroup name="mode" label="Como importar" value={mode} onChange={onMode}>
            <Radio value="upsert">Atualizar e incluir: cria quem é novo e atualiza quem já existe. Ninguém é suspenso.</Radio>
            <Radio value="full_sync">Sincronização total: além disso, suspende os {t.students} ativos que não estão na planilha.</Radio>
          </RadioGroup>
        ) : (
          <input type="hidden" name="mode" value="upsert" />
        )}
        {kind === "student" ? <p className="text-label-sm font-normal text-muted-foreground">A importação só adiciona responsáveis; para remover, use a ficha do {t.student}. As colunas de responsável são opcionais e valem só para menores de 18 anos.</p> : null}
        <div className="flex flex-col gap-1">
          <Switch name="updateSuspended" isSelected={updateSuspended} onChange={onUpdateSuspended}>
            Atualizar os dados de cadastros suspensos (sem reativar)
          </Switch>
          <p className="text-label-sm font-normal text-muted-foreground">
            Desligado, quem está suspenso é ignorado. Ligado, curso, turma e contatos são atualizados, mas a pessoa continua suspensa. Reativar é sempre manual, na ficha.
          </p>
        </div>
        <DropZone name="file" accept={[".csv", "text/csv", "application/vnd.ms-excel", "text/plain"]} maxBytes={MAX_IMPORT_BYTES}
          title="Escolher arquivo CSV" hint="ou arraste aqui · até 2 MB" formatError="Envie a planilha salva como CSV." onFile={onFile} errors={fileErrors} />
      </div>
    </Card>
  );
}
