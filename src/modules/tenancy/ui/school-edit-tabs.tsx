"use client";

import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Tab, TabList, TabPanel } from "react-aria-components";
import type { EditTab } from "./school-edit-model";

const TAB_LABEL: Record<EditTab, string> = { dados: "Dados", plano: "Plano e limite", identificacao: "Identificação", dependentes: "Dependentes" };

/** Same look as shared `Tabs` (44px, brand underline), plus a mark on the tabs whose fields the server refused. */
export function EditTabList({ errors }: { errors: readonly EditTab[] }) {
  return (
    <TabList aria-label="Partes da edição" className="flex gap-1 overflow-x-auto border-b border-border">
      {(Object.keys(TAB_LABEL) as EditTab[]).map((id) => (
        <Tab
          key={id}
          id={id}
          className="relative inline-flex h-11 cursor-pointer items-center gap-1.5 px-3.5 text-sm font-medium whitespace-nowrap text-muted-foreground outline-none data-focus-visible:outline-2 data-focus-visible:outline-focus data-selected:font-semibold data-selected:text-foreground data-selected:after:absolute data-selected:after:inset-x-2.5 data-selected:after:-bottom-px data-selected:after:h-0.5 data-selected:after:rounded-sm data-selected:after:bg-brand"
        >
          {TAB_LABEL[id]}
          {errors.includes(id) ? (
            <span className="inline-flex items-center text-denied">
              <CircleAlert aria-hidden className="size-4" />
              <span className="sr-only">(com erro)</span>
            </span>
          ) : null}
        </Tab>
      ))}
    </TabList>
  );
}

/**
 * Stays mounted while hidden (`shouldForceMount` + `hidden` on `data-inert`), so the fields of every data
 * tab are posted with the one form. The intro line says what the tab changes and who is affected.
 */
export function EditPanel({ id, intro, children }: { id: EditTab; intro: string; children: ReactNode }) {
  return (
    <TabPanel id={id} shouldForceMount className="flex flex-col gap-4 outline-none data-inert:hidden">
      <p className="max-w-[72ch] text-body-md text-muted-foreground">{intro}</p>
      {children}
    </TabPanel>
  );
}
