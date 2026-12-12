import type { EditableSchool } from "../domain/school-edit";

/** Tabs of the support edit page, in order. `dependentes` holds the switches that save on their own. */
export const EDIT_TABS = ["dados", "plano", "identificacao", "dependentes"] as const;
export type EditTab = (typeof EDIT_TABS)[number];

export const parseEditTab = (value: unknown): EditTab => (EDIT_TABS as readonly unknown[]).includes(value) ? (value as EditTab) : "dados";

/** The posted fields, in the order they appear across the tabs. */
const FIELDS = ["kind", "name", "city", "state", "networkId", "whatsapp", "planId", "memberLimit", "slug", "memberCodePrefix"] as const;
export type EditField = (typeof FIELDS)[number];
export type EditValues = Record<EditField, string>;

const FIELD_TAB: Record<EditField, EditTab> = {
  kind: "dados", name: "dados", city: "dados", state: "dados", networkId: "dados", whatsapp: "dados",
  planId: "plano", memberLimit: "plano", slug: "identificacao", memberCodePrefix: "identificacao",
};

const FIELD_LABEL: Record<EditField, string> = {
  kind: "Tipo", name: "Nome", city: "Cidade", state: "UF", networkId: "Rede", whatsapp: "WhatsApp",
  planId: "Plano", memberLimit: "Limite", slug: "Identificador", memberCodePrefix: "Prefixo",
};

export function initialEditValues(school: EditableSchool): EditValues {
  return {
    kind: school.kind, name: school.name, city: school.city ?? "", state: school.state ?? "", networkId: school.networkId ?? "",
    whatsapp: school.whatsapp ?? "", planId: school.planId, memberLimit: String(school.memberLimit), slug: school.slug, memberCodePrefix: school.memberCodePrefix,
  };
}

// The server trims text, normalizes the phone to digits and the prefix to upper case: compare the same way.
function normalize(field: EditField, value: string): string {
  if (field === "whatsapp") return value.replace(/\D/g, "");
  if (field === "memberCodePrefix") return value.trim().toUpperCase();
  return value.trim();
}

export function changedFields(initial: EditValues, current: EditValues): EditField[] {
  return FIELDS.filter((f) => normalize(f, initial[f]) !== normalize(f, current[f]));
}

/** "3 alterações: Tipo, Nome, Plano" — the line above "Salvar alterações". */
export function changesSummary(fields: readonly EditField[]): string {
  if (fields.length === 0) return "Nenhuma alteração ainda. Mude os campos em qualquer aba e salve tudo de uma vez.";
  const names = fields.map((f) => FIELD_LABEL[f]).join(", ");
  return `${fields.length} ${fields.length === 1 ? "alteração" : "alterações"}: ${names}`;
}

/** Tabs holding a field the server refused, in tab order. `reason` and `_form` live outside the tabs. */
export function tabsWithErrors(fields: Readonly<Record<string, readonly string[] | undefined>> | undefined): EditTab[] {
  if (!fields) return [];
  const bad = new Set(Object.entries(fields).filter(([name, errors]) => name in FIELD_TAB && errors && errors.length > 0).map(([name]) => FIELD_TAB[name as EditField]));
  return EDIT_TABS.filter((t) => bad.has(t));
}
