import { ACCESS_FILTER_LABEL, ACCESS_FILTERS, PHOTO_FILTER_LABEL, PHOTO_FILTERS } from "@/modules/membership";
import type { FilterSelect } from "@/shared/ui/filter-bar";

/** The "Foto" and "Acesso" selects next to "Situação" on a members list (school and admin). */
export function memberSelects(query: { foto: string; acesso: string }): FilterSelect[] {
  return [
    { name: "foto", label: "Foto", value: query.foto, options: [{ value: "", label: "Todas" }, ...PHOTO_FILTERS.map((f) => ({ value: f, label: PHOTO_FILTER_LABEL[f] }))] },
    { name: "acesso", label: "Acesso", value: query.acesso, options: [{ value: "", label: "Todos" }, ...ACCESS_FILTERS.map((f) => ({ value: f, label: ACCESS_FILTER_LABEL[f] }))] },
  ];
}
