import { dateTimeLabel } from "@/shared/domain/date-time";
import type { DenyDetail, DenyReason, MissingPhoto } from "./verdict";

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

/** D183: what the attendant reads, and says to the person, about the one courtesy: still available, or already used. */
export function courtesyText(reason: DenyReason, used: boolean): { note: string; say: string } {
  const ready = reason === "foto_pendente" ? "a foto precisa estar aprovada" : "a carteirinha precisa estar em dia";
  return used
    ? { note: "Já foi usada. Não dá para conceder outra.", say: `A cortesia vale uma vez só e já foi usada. Para ter o desconto, ${ready}.` }
    : { note: "Você pode dar o desconto desta vez. É uma vez só por pessoa.", say: `Desta vez a loja pode dar o desconto como cortesia, uma única vez. Na próxima, ${ready}.` };
}

/** What the red screen says when the photo is the card's only problem: why, what to tell the person, and the next step. `org` is "escola"/"empresa". */
export function missingPhotoText(state: MissingPhoto, org: string): DenyText & { say: string; next: string } {
  switch (state) {
    case "never_sent":
      return { title: "Foto ainda não enviada", hint: NO_DISCOUNT, say: `Sua carteirinha ainda está sem foto. É só enviar pelo app, e a ${org} confere.`, next: `A pessoa abre o app, entra em Foto e envia. O desconto vale depois que a ${org} aprovar.` };
    case "pending":
      return { title: "Foto esperando aprovação", hint: NO_DISCOUNT, say: `Sua foto já foi enviada e está esperando a ${org} aprovar. Assim que ela aprovar, o desconto vale.`, next: `A pessoa não precisa enviar de novo. Quem aprova é a ${org}.` };
    case "rejected":
      return { title: `A ${org} pediu outra foto`, hint: NO_DISCOUNT, say: `A ${org} pediu uma foto nova. O motivo está no app, em Foto.`, next: `A pessoa envia outra foto pelo app. O desconto vale depois que a ${org} aprovar.` };
  }
}
