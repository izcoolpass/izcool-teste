import { dateTimeLabel } from "@/shared/domain/date-time";
import type { DenyDetail, DenyReason } from "./verdict";

/**
 * What the red screen says (§5.5): the reason first and plain, never accusing the person in front
 * of the line, always pointing at the school. `hint` is what the attendant does next.
 */
export interface DenyText {
  title: string;
  hint: string;
}

const SCHOOL = "A instituição resolve com a pessoa.";
const NO_DISCOUNT = "Não conceder o desconto.";

const TEXT: Record<DenyReason, DenyText> = {
  nao_encontrado: { title: "Cadastro não encontrado", hint: "Confira o CPF ou o código e tente de novo." },
  foto_pendente: { title: "Foto ainda não aprovada", hint: `${NO_DISCOUNT} A pessoa envia a foto pelo app e a instituição aprova.` },
  dependente_nao_aprovado: { title: "Dependente ainda não aprovado", hint: `${NO_DISCOUNT} ${SCHOOL}` },
  aluno_suspenso: { title: "Carteirinha suspensa", hint: `${NO_DISCOUNT} ${SCHOOL}` },
  vinculo_encerrado: { title: "Vínculo encerrado", hint: `${NO_DISCOUNT} ${SCHOOL}` },
  matricula_cancelada: { title: "Matrícula cancelada", hint: `${NO_DISCOUNT} ${SCHOOL}` },
  carteirinha_vencida: { title: "Carteirinha vencida", hint: `${NO_DISCOUNT} ${SCHOOL}` },
  escola_inativa: { title: "Instituição fora do programa", hint: `${NO_DISCOUNT} A instituição resolve com a plataforma.` },
  parceria_encerrada: { title: "Parceria não está ativa", hint: `${NO_DISCOUNT} A instituição e a loja resolvem entre si.` },
  promocao_encerrada: { title: "Promoção encerrada", hint: NO_DISCOUNT },
  fora_do_horario: { title: "Fora do dia ou horário da oferta", hint: NO_DISCOUNT },
  esgotado: { title: "Oferta esgotada", hint: NO_DISCOUNT },
  limite_atingido: { title: "Limite de uso atingido", hint: NO_DISCOUNT },
  offline_expired: { title: "Uso offline fora do prazo", hint: NO_DISCOUNT },
};

export function denyText(reason: DenyReason, options: { nextAt?: Date | null; timeZone?: string; detail?: DenyDetail } = {}): DenyText {
  const base = TEXT[reason];
  const detail = options.detail;
  if (typeof detail === "object") {
    const back = options.nextAt && options.timeZone ? ` Volta a valer em ${dateTimeLabel(options.nextAt, options.timeZone)}.` : "";
    return { title: "Só para quem não vem há um tempo", hint: `Esta oferta é para quem não vem há ${detail.days} dias ou mais. ${NO_DISCOUNT}${back}` };
  }
  if (reason === "fora_do_horario" && options.detail === "birthday") return { title: "Só no mês do aniversário", hint: NO_DISCOUNT };
  if (reason === "limite_atingido" && options.detail === "first_visit") return { title: "Só na primeira visita", hint: "Esta pessoa já usou um benefício da loja. Não conceder este desconto." };
  if (options.nextAt && options.timeZone && (reason === "limite_atingido" || reason === "fora_do_horario")) {
    return { title: base.title, hint: `${NO_DISCOUNT} Volta a valer em ${dateTimeLabel(options.nextAt, options.timeZone)}.` };
  }
  return base;
}
