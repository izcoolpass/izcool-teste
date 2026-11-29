/** What the store has done so far: the facts the checklist is computed from. */
export interface OnboardingFacts {
  activePartnership: boolean;
  phone: string | null;
  whatsapp: string | null;
  locations: number;
  activeStaff: number;
  offers: number;
}

export type OnboardingStepId = "partnership" | "profile" | "address" | "staff" | "offer";

export interface OnboardingStep {
  id: OnboardingStepId;
  label: string;
  /** What is missing, in one sentence. Shown while the step is open. */
  hint: string;
  done: boolean;
  href: string;
}

export interface Onboarding {
  steps: readonly OnboardingStep[];
  doneCount: number;
  /** The first step still open: where the owner goes next. Null when everything is done. */
  next: OnboardingStep | null;
}

/**
 * The store owner's "primeiros passos", in the order they unblock each other. A step is done by
 * something the owner can see in the screens: an optional field never holds a step open, so the
 * profile asks only for a way to reach the store (phone or WhatsApp).
 */
export function storeOnboarding(f: OnboardingFacts): Onboarding {
  const steps: OnboardingStep[] = [
    { id: "partnership", label: "Aceitar o convite de uma instituição", href: "/parceiro/escolas", done: f.activePartnership, hint: "Uma escola ou empresa precisa convidar a loja. Quando o convite chegar, aceite aqui." },
    { id: "profile", label: "Completar o perfil da loja", href: "/parceiro/perfil", done: Boolean(f.phone || f.whatsapp), hint: "Informe um telefone ou o WhatsApp para quem tem a carteirinha falar com a loja." },
    { id: "address", label: "Cadastrar o endereço", href: "/parceiro/enderecos", done: f.locations > 0, hint: "Cadastre rua, número, bairro e os horários de funcionamento." },
    { id: "staff", label: "Cadastrar um atendente com PIN", href: "/parceiro/equipe", done: f.activeStaff > 0, hint: "Cada atendente tem um PIN de 4 números para abrir o turno no balcão." },
    { id: "offer", label: "Criar a primeira oferta", href: "/parceiro/ofertas", done: f.offers > 0, hint: "Crie o primeiro desconto: o catálogo só mostra o que a loja oferece." },
  ];
  return { steps, doneCount: steps.filter((s) => s.done).length, next: steps.find((s) => !s.done) ?? null };
}
