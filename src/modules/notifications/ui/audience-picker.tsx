"use client";

import { Checkbox } from "@/shared/ui/checkbox";
import { Radio, RadioGroup } from "@/shared/ui/radio";
import { SelectField } from "@/shared/ui/select-field";
import { TextField } from "@/shared/ui/text-field";
import { PLATFORM_ROLE_LABEL, PLATFORM_ROLES, type PlatformScope } from "../domain/platform";

export interface Choice {
  id: string;
  name: string;
}

export interface AudienceOptions {
  schools: readonly Choice[];
  networks: readonly Choice[];
  partners: readonly Choice[];
  /** The account of `?conta=<id>`, when the admin came from an account page. */
  account: Choice | null;
}

const SCOPE_LABEL: Record<PlatformScope, string> = { all: "Todas as contas", schools: "Instituições", network: "Uma rede", partner: "Uma loja", account: "Uma conta" };

const toOptions = (list: readonly Choice[]) => list.map((c) => ({ value: c.id, label: c.name }));

/** D155 — scope, the ids that scope needs, and (except for one account) the roles that receive. */
export function AudiencePicker({ scope, onScope, options, errors }: { scope: PlatformScope; onScope: (scope: PlatformScope) => void; options: AudienceOptions; errors: (name: string) => string[] | undefined }) {
  return (
    <div className="flex flex-col gap-4">
      <RadioGroup name="scope" label="Quem recebe" value={scope} onChange={(v) => onScope(v as PlatformScope)} errors={errors("scope")} layout="grid">
        {(Object.keys(SCOPE_LABEL) as PlatformScope[]).map((s) => (
          <Radio key={s} value={s}>
            {SCOPE_LABEL[s]}
          </Radio>
        ))}
      </RadioGroup>
      {scope === "schools" ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-label-md font-semibold">Instituições</legend>
          <div className="flex max-h-64 flex-col gap-3 overflow-y-auto rounded-card border border-border p-3">
            {options.schools.map((c) => (
              <Checkbox key={c.id} name="ids" value={c.id}>
                {c.name}
              </Checkbox>
            ))}
          </div>
          {errors("ids")?.map((e) => <p key={e} className="text-label-sm text-denied">{e}</p>)}
        </fieldset>
      ) : null}
      {scope === "network" || scope === "partner" ? (
        <SelectField name="ids" label={scope === "network" ? "Rede" : "Loja"} options={toOptions(scope === "network" ? options.networks : options.partners)} errors={errors("ids")} className="max-w-sm" />
      ) : null}
      {scope === "account" ? (
        <TextField name="ids" label="Código da conta" defaultValue={options.account?.id ?? ""} description={options.account ? `Conta escolhida: ${options.account.name}.` : "Abra a conta em Contas e use Mandar aviso."} errors={errors("ids")} />
      ) : null}
      {scope !== "account" ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-label-md font-semibold">Quais papéis recebem</legend>
          <p className="text-label-sm text-muted-foreground">Sem marcar nenhum, todos os papéis do público recebem.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {PLATFORM_ROLES.map((r) => (
              <Checkbox key={r} name="roles" value={r}>
                {PLATFORM_ROLE_LABEL[r]}
              </Checkbox>
            ))}
          </div>
        </fieldset>
      ) : null}
    </div>
  );
}
