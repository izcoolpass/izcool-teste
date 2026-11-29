import type { SitePage } from "./links";

/** Title and description of each page, taken from the page's own copy. Pure, so the SEO text is tested. */
export const PAGE_META: Record<SitePage, { title: string; description: string }> = {
  "/": {
    title: "Izcool pass: a carteirinha que abre portas no bairro",
    description: "Alunos e colaboradores mostram a carteirinha digital nas lojas perto da escola ou da empresa. A instituição escolhe as lojas, e a loja confere a pessoa no balcão.",
  },
  "/escolas": {
    title: "Para escolas e empresas | Izcool pass",
    description: "O Izcool pass entrega a carteirinha digital de alunos ou colaboradores e uma rede própria de lojas parceiras, com um painel para a escola ou o RH cuidar de tudo.",
  },
  "/lojas": {
    title: "Para lojas | Izcool pass",
    description: "Atenda o público de escolas e empresas parceiras. A loja entra por convite, cria os benefícios e confere a pessoa com o CPF ou o código, sem leitor de QR code.",
  },
  "/alunos": {
    title: "Para alunos e famílias | Izcool pass",
    description: "Ative com o código que a escola entregou, envie a sua foto e use os benefícios das lojas perto da escola.",
  },
  "/seguranca": {
    title: "Segurança e privacidade | Izcool pass",
    description: "Muitos alunos são menores de idade. O Izcool pass guarda só o que precisa e mostra cada dado só a quem precisa dele.",
  },
  "/contato": {
    title: "Fale com a gente | Izcool pass",
    description: "Conte um pouco sobre a escola ou a empresa. A gente responde pelo e-mail ou pelo WhatsApp que você deixar.",
  },
};

export const OG_IMAGE = { url: "/brand/og-image.png", width: 1200, height: 630, alt: "Izcool pass: a carteirinha que abre portas no bairro" } as const;
