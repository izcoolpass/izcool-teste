/**
 * All platform brand identity lives here (D34; name set in D86 — "izcool" is the parent brand; v1.3 name and tagline in D123).
 * In prose the name is "Izcool pass" (capital I); only the logo artwork stays lowercase.
 * Schools bring their own brand (white-label card); this is the platform's.
 */
export const brand = {
  name: "Izcool pass",
  shortName: "Izcool",
  tagline: "A carteirinha que abre portas no bairro.",
  /** Description of the install manifest and of the share cards (brand kit v1.3). */
  description: "Clube de benefícios do bairro: a sua escola abre portas no comércio ao redor.",
  /** The card footer keeps the logo's lowercase spelling. */
  poweredBy: "by izcool pass",
  supportEmail: "contato@izcool.com.br",
  locale: "pt-BR",
  currency: "BRL",
  themeColor: "#1A4BFF",
  backgroundColor: "#F6F8FF",
} as const;
