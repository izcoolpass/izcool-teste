import { clientTerms, type ClientTerms } from "@/shared/domain/client-terms";

/** What the school has done so far: the facts its first steps are computed from. */
export interface SchoolOnboardingFacts {
  /** The school sent its logo (the colour always has a value, so it cannot hold the step open). */
  hasLogo: boolean;
  /** Cards registered, typed or imported, in any status. */
  registered: number;
  /** Active cards whose holder already created the access. */
  activated: number;
  /** Stores with an accepted, active parceria. */
  activePartners: number;
  /** At least one photo was approved in the moderation queue. */
  approvedPhoto: boolean;
}

export type SchoolStepId = "identity" | "members" | "activation" | "partner" | "photo";

export interface SchoolStep {
  id: SchoolStepId;
  label: string;
  /** What is missing, in one sentence, for the person looking at it. Shown while the step is open. */
  hint: string;
  done: boolean;
  href: string;
  /** False when only the coordination can do it and the viewer is the office. */
  canAct: boolean;
}

export interface SchoolOnboarding {
  steps: readonly SchoolStep[];
  doneCount: number;
  /** The first open step the viewer can do. Null when everything is done or the rest waits on the coordination. */
  next: SchoolStep | null;
  complete: boolean;
}

/**
 * The school's "primeiros passos", in the order they unblock each other: the card's look, the
 * people, their access, a store to use it at, and the photo that makes the card valid at the
 * counter. Configuration and stores belong to the coordination (school_admin); the office sees
 * those steps with who to ask, and its "next" skips them.
 */
export function schoolOnboarding(f: SchoolOnboardingFacts, viewer: { isCoordinator: boolean }, t: ClientTerms = clientTerms(null)): SchoolOnboarding {
  const coord = viewer.isCoordinator;
  const ask = `Peça ${t.kind === "school" ? "à coordenação" : "ao RH"}:`;
  const steps: SchoolStep[] = [
    {
      id: "identity", label: `Enviar o logo e escolher a cor da ${t.org}`, href: "/instituicao/configuracoes", done: f.hasLogo, canAct: coord,
      hint: coord ? `A carteirinha leva o logo e a cor da ${t.org}. Envie o logo e confira a cor.` : `${ask} a carteirinha leva o logo e a cor da ${t.org}.`,
    },
    {
      id: "members", label: `Cadastrar ou importar os ${t.students}`, href: "/instituicao/membros", done: f.registered > 0, canAct: true,
      hint: t.kind === "school" ? "Cadastre um aluno ou importe a planilha da turma inteira de uma vez." : "Cadastre um colaborador ou importe a planilha de todos de uma vez.",
    },
    {
      id: "activation", label: "Entregar os códigos de ativação", href: "/instituicao/codigos", done: f.activated > 0, canAct: true,
      hint: "Gere os códigos, imprima e entregue. O passo fecha quando a primeira pessoa ativar a carteirinha.",
    },
    {
      id: "partner", label: "Ter uma loja parceira ativa", href: "/instituicao/parceiros", done: f.activePartners > 0, canAct: coord,
      hint: coord ? "Convide uma loja. O passo fecha quando ela aceitar o convite." : `${ask} uma loja precisa ser convidada e aceitar o convite.`,
    },
    {
      id: "photo", label: "Aprovar a primeira foto", href: "/instituicao/fotos", done: f.approvedPhoto, canAct: true,
      hint: "Depois de ativar, cada pessoa envia a foto. Aprove na fila para a carteirinha valer no balcão.",
    },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  return { steps, doneCount, next: steps.find((s) => !s.done && s.canAct) ?? null, complete: doneCount === steps.length };
}
