import { ACCESS_FILTER_LABEL, ACCESS_FILTERS, PHOTO_FILTER_LABEL, PHOTO_FILTERS, type MemberSortKey } from "@/modules/membership";
import type { FilterSelect } from "@/shared/ui/filter-bar";

/** The "Foto" and "Acesso" selects next to "Situação" on a members list (school and admin). */
const SORT_LABEL: Record<MemberSortKey, string> = { nome: "Nome", carteirinha: "Carteirinha", detalhe: "Curso, turma, cargo ou setor", foto: "Foto", acesso: "Acesso", situacao: "Situação" };

/**
 * The "Foto" and "Acesso" selects next to "Situação" on a members list (school and admin), plus "Ordenar por"
 * on phones only: below 600 px the table becomes cards, which have no sortable headers.
 */
export function memberSelects(query: { foto: string; acesso: string; ordem: MemberSortKey }): FilterSelect[] {
  return [
    { name: "foto", label: "Foto", value: query.foto, options: [{ value: "", label: "Todas" }, ...PHOTO_FILTERS.map((f) => ({ value: f, label: PHOTO_FILTER_LABEL[f] }))] },
    { name: "acesso", label: "Acesso", value: query.acesso, options: [{ value: "", label: "Todos" }, ...ACCESS_FILTERS.map((f) => ({ value: f, label: ACCESS_FILTER_LABEL[f] }))] },
    { name: "ordem", label: "Ordenar por", value: query.ordem, className: "sm:hidden", options: Object.entries(SORT_LABEL).map(([value, label]) => ({ value, label })) },
  ];
}
