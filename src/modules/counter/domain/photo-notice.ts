import type { DenyReason, MissingPhoto } from "./verdict";

/**
 * The cards of one lookup whose only problem is the photo, and only when no card of the lookup is
 * free of problems (with two cards the attendant simply uses the good one). Their ids get one notice.
 */
export function photoNoticeTargets(cards: readonly { memberId: string; problems: readonly DenyReason[]; missingPhoto: MissingPhoto | null }[]): string[] {
  if (cards.some((c) => c.problems.length === 0)) return [];
  return cards.filter((c) => c.missingPhoto !== null && c.problems.length === 1 && c.problems[0] === "foto_pendente").map((c) => c.memberId);
}

/** Sent at the lookup, before any courtesy (D183), so it never says the discount was denied. The notice to the person (guardians read it too, so no name and no store) and to the institution (no name either, D160). `org` is "escola"/"empresa". */
export function photoNoticeCopy(state: MissingPhoto, org: string) {
  const person = {
    never_sent: { title: "Envie a foto", body: "Uma loja parceira consultou a carteirinha, e ela está sem foto. Envie a foto para usar os benefícios." },
    pending: { title: "A foto espera aprovação", body: `Uma loja parceira consultou a carteirinha, e a foto ainda espera a aprovação da ${org}. Não é preciso enviar de novo.` },
    rejected: { title: "Envie uma nova foto", body: `Uma loja parceira consultou a carteirinha, e a última foto foi recusada pela ${org}. Veja o motivo e envie outra.` },
  }[state];
  const school = {
    never_sent: "Uma pessoa tentou usar um benefício e ainda não enviou a foto. Abra a ficha para ver quem é.",
    pending: "Uma pessoa tentou usar um benefício e a foto dela espera aprovação. Abra a ficha para ver quem é.",
    rejected: "Uma pessoa tentou usar um benefício, mas a última foto foi recusada e ela ainda não enviou outra. Abra a ficha para ver quem é.",
  }[state];
  return { person, school: { title: "Carteirinha sem foto aprovada no balcão", body: school } };
}
