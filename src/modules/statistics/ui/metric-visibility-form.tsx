"use client";

import { useActionState, useMemo, useState } from "react";
import { metricDef, type MetricKey } from "@/shared/domain/metrics";
import { withSuccessToast } from "@/shared/ui/action-toast";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Checkbox } from "@/shared/ui/checkbox";
import { FormError, type FormState } from "@/shared/ui/form-status";

/** One thing the role may see: a metric (`dimension` "") or one detail of it. */
export interface MetricChoice {
  id: string;
  metric: MetricKey;
  dimension: string;
  byDefault: boolean;
}

interface GroupProps {
  name: string;
  choices: readonly MetricChoice[];
  on: ReadonlySet<string>;
  set: (ids: readonly string[], visible: boolean) => void;
}

function Group({ name, choices, on, set }: GroupProps) {
  const metrics = choices.filter((c) => c.dimension === "");
  const all = choices.map((c) => c.id);
  const shown = metrics.filter((m) => on.has(m.id)).length;
  const details = (metric: MetricKey) => choices.filter((c) => c.metric === metric && c.dimension !== "");
  return (
    <Card as="section" aria-label={name} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-title-md">{name} <span className="text-body-md font-normal text-muted-foreground">({shown} de {metrics.length})</span></h2>
        <span className="flex flex-wrap gap-2">
          <Button variant="ghost" onPress={() => set(all, true)} aria-label={`Marcar tudo em ${name}`}>Marcar tudo</Button>
          <Button variant="ghost" onPress={() => set(all, false)} aria-label={`Desmarcar tudo em ${name}`}>Desmarcar tudo</Button>
        </span>
      </div>
      <ul className="flex flex-col divide-y divide-border">
        {metrics.map((m) => (
          <li key={m.id} className="flex flex-col py-1">
            {/* Ticking a metric brings its details; each can be taken off on its own. */}
            <Checkbox className="min-h-11 items-center" isSelected={on.has(m.id)} onChange={(v) => set([m.id, ...details(m.metric).map((d) => d.id)], v)}>{metricDef(m.metric).label}</Checkbox>
            {on.has(m.id) && details(m.metric).length > 0 ? (
              <div role="group" aria-label={`Detalhes de ${metricDef(m.metric).label}`} className="flex flex-wrap gap-x-5 pl-8">
                {details(m.metric).map((d) => (
                  <Checkbox key={d.id} className="min-h-11 items-center" isSelected={on.has(d.id)} onChange={(v) => set([d.id], v)}>{metricDef(m.metric).dims[d.dimension]}</Checkbox>
                ))}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** D174 — what one role sees: each metric, and each detail of it. Saved as a whole, per role. */
export function MetricVisibilityForm({ role, roleLabel, choices, visible, action }: {
  role: string;
  roleLabel: string;
  choices: readonly MetricChoice[];
  visible: readonly string[];
  action: (state: FormState, data: FormData) => Promise<FormState>;
}) {
  const [on, setOn] = useState<ReadonlySet<string>>(() => new Set(visible));
  const save = useMemo(() => withSuccessToast(action, `Métricas salvas: ${roleLabel}.`), [action, roleLabel]);
  const [state, submit, pending] = useActionState(save, null);
  const set = (ids: readonly string[], value: boolean) =>
    setOn((current) => {
      const next = new Set(current);
      for (const id of ids) if (value) next.add(id); else next.delete(id);
      return next;
    });
  const groups = [...new Set(choices.map((c) => metricDef(c.metric).group))];
  return (
    <form action={submit} className="flex flex-col gap-4">
      <input type="hidden" name="role" value={role} />
      {[...on].map((id) => <input key={id} type="hidden" name="visible" value={id} />)}
      <FormError state={state} title="Não foi possível salvar" />
      {groups.map((g) => <Group key={g} name={g} choices={choices.filter((c) => metricDef(c.metric).group === g)} on={on} set={set} />)}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" loading={pending}>Salvar</Button>
        <Button variant="secondary" onPress={() => setOn(new Set(choices.filter((c) => c.byDefault).map((c) => c.id)))}>Voltar ao padrão</Button>
        <span className="text-body-md text-muted-foreground">&quot;Voltar ao padrão&quot; só vale depois de salvar.</span>
      </div>
    </form>
  );
}
