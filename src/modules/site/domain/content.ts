import { CONTACT_EMAIL } from "./links";

/**
 * D130: the text of the marketing site that the super admin edits. The code keeps the DEFAULTS (an empty table renders
 * exactly the site that was deployed); the database only holds overrides. Pure, so the rules are unit-tested.
 */

export const COPY_PAGES = ["home", "alunos", "escolas", "lojas"] as const;
export type CopyPage = (typeof COPY_PAGES)[number];

export const PAGE_FIELDS = ["eyebrow", "title", "subtitle", "ctaLabel", "finalTitle", "finalText"] as const;
export type PageField = (typeof PAGE_FIELDS)[number];

export type SiteKey = `${CopyPage}.${PageField}` | "footer.tagline" | "contact.email" | "contact.whatsapp";

export const PAGE_TITLE: Record<CopyPage, string> = { home: "Página inicial", alunos: "Alunos", escolas: "Escolas e empresas", lojas: "Lojas" };

export const SITE_LEAD = "Conte um pouco sobre a escola ou a empresa. A gente responde pelo e-mail ou pelo WhatsApp que você deixar.";
export const SITE_TAGLINE = "A carteirinha que abre portas no bairro.";

const pageCopy = (c: Record<PageField, string>, page: CopyPage) => PAGE_FIELDS.map((f) => [`${page}.${f}`, c[f]] as const);

export const DEFAULT_COPY: Record<SiteKey, string> = Object.fromEntries([
  ...pageCopy(
    {
      eyebrow: "clube de benefícios do bairro",
      title: "A carteirinha que\nabre {portas}\nno bairro.",
      subtitle: "Alunos e colaboradores mostram a carteirinha digital nas lojas perto da escola ou da empresa. A instituição escolhe as lojas, e a loja confere a pessoa no balcão.",
      ctaLabel: "Quero na minha escola ou empresa",
      finalTitle: "Leve o Izcool pass para a sua escola ou empresa",
      finalText: SITE_LEAD,
    },
    "home",
  ),
  ...pageCopy(
    {
      eyebrow: "para alunos e famílias",
      title: "Sua carteirinha\nno {celular}",
      subtitle: "Ative com o código que a escola entregou, envie a sua foto e use os benefícios das lojas perto da escola.",
      ctaLabel: "Ativar com o código da escola",
      finalTitle: "Recebeu o código\nda escola?",
      finalText: "Ative a carteirinha agora. Se a sua escola ainda não usa o Izcool pass, mostre este site para a coordenação.",
    },
    "alunos",
  ),
  ...pageCopy(
    {
      eyebrow: "para escolas e empresas",
      title: "Uma rede de benefícios\n{da sua instituição}",
      subtitle: "O Izcool pass entrega a carteirinha digital de alunos ou colaboradores e uma rede própria de lojas parceiras, com um painel para a escola ou o RH cuidar de tudo.",
      ctaLabel: "Quero na minha escola ou empresa",
      finalTitle: "Vamos conversar sobre\na sua instituição?",
      finalText: SITE_LEAD,
    },
    "escolas",
  ),
  ...pageCopy(
    {
      eyebrow: "para lojas",
      title: "Clientes do bairro,\nconferidos no {balcão}",
      subtitle: "Atenda o público de escolas e empresas parceiras. A loja entra por convite, cria os benefícios e confere a pessoa com o CPF ou o código, sem leitor de QR code.",
      ctaLabel: "Falar com a gente",
      finalTitle: "Uma escola ou empresa\nperto já usa o Izcool pass?",
      finalText: "A loja entra por convite de uma escola ou empresa. Se nenhuma perto de você usa ainda, fale com a gente.",
    },
    "lojas",
  ),
  ["footer.tagline", SITE_TAGLINE],
  ["contact.email", CONTACT_EMAIL],
  ["contact.whatsapp", ""],
]) as Record<SiteKey, string>;

export const SITE_KEYS = Object.keys(DEFAULT_COPY) as SiteKey[];
export const isSiteKey = (value: string): value is SiteKey => Object.hasOwn(DEFAULT_COPY, value);

export interface FieldMeta {
  label: string;
  max: number;
  /** "title" fields keep line breaks and {highlight} marks; every other field is one line. */
  kind: "title" | "line" | "text" | "email" | "phone";
  help?: string;
}

const PAGE_FIELD_META: Record<PageField, FieldMeta> = {
  eyebrow: { label: "Selo acima do título", max: 60, kind: "line" },
  title: { label: "Título", max: 120, kind: "title", help: "Uma linha nova quebra o título. Palavras entre chaves, como {portas}, ficam em destaque." },
  subtitle: { label: "Texto de apoio", max: 280, kind: "text" },
  ctaLabel: { label: "Botão principal", max: 40, kind: "line" },
  finalTitle: { label: "Título do convite final", max: 100, kind: "title", help: "O bloco azul no fim da página. Mesmas regras do título." },
  finalText: { label: "Texto do convite final", max: 280, kind: "text" },
};

export function fieldMeta(key: SiteKey): FieldMeta {
  if (key === "footer.tagline") return { label: "Frase do rodapé", max: 80, kind: "line" };
  if (key === "contact.email") return { label: "E-mail de contato", max: 160, kind: "email", help: "Aparece no rodapé e na página de contato." };
  if (key === "contact.whatsapp") return { label: "WhatsApp de contato", max: 20, kind: "phone", help: "Opcional. Com DDD. Aparece no rodapé e na página de contato." };
  return PAGE_FIELD_META[key.slice(key.indexOf(".") + 1) as PageField];
}

export const IMAGE_KEYS = ["home", "alunos", "escolas", "lojas", "og"] as const;
export type ImageKey = (typeof IMAGE_KEYS)[number];
export const isImageKey = (value: string): value is ImageKey => (IMAGE_KEYS as readonly string[]).includes(value);

export interface SiteImage {
  file: string;
  /** Required for a hero image; the share image has none. */
  alt: string | null;
}

export type StoredContent = Partial<Record<SiteKey, string>>;
export type StoredImages = Partial<Record<ImageKey, SiteImage>>;

export interface ResolvedSite {
  copy: Record<SiteKey, string>;
  images: StoredImages;
}

/** Overrides over defaults. A blank or unknown value never wins: the default stays. */
export function resolveSite(content: Readonly<Record<string, unknown>>, images: Readonly<Record<string, unknown>>): ResolvedSite {
  const copy = { ...DEFAULT_COPY };
  for (const key of SITE_KEYS) {
    const value = content[key];
    if (typeof value === "string" && value.trim() !== "") copy[key] = value;
  }
  const kept: StoredImages = {};
  for (const key of IMAGE_KEYS) {
    const image = images[key];
    if (image && typeof image === "object" && "file" in image && typeof image.file === "string" && IMAGE_FILE.test(image.file)) {
      const alt = "alt" in image && typeof image.alt === "string" ? image.alt : null;
      kept[key] = { file: image.file, alt };
    }
  }
  return { copy, images: kept };
}

export const DEFAULT_SITE: ResolvedSite = resolveSite({}, {});

/** File names the server writes: `hero-<page>-<uuid>.webp` and `og-<uuid>.jpg`. */
export const IMAGE_FILE = /^(?:hero-(?:home|alunos|escolas|lojas)-[0-9a-f-]{36}\.webp|og-[0-9a-f-]{36}\.jpg)$/;

export const imageFileName = (key: ImageKey, id: string): string => (key === "og" ? `og-${id}.jpg` : `hero-${key}-${id}.webp`);
export const imageObjectPath = (file: string): string => `site/${file}`;
export const imageUrl = (file: string): string => `/api/site-assets/${file}`;

/** Keys whose value differs, as `{ before, after }` with only those keys (the audit entry). */
export function diffContent(before: StoredContent, after: StoredContent): { before: StoredContent; after: StoredContent } {
  const b: StoredContent = {};
  const a: StoredContent = {};
  for (const key of SITE_KEYS) {
    if ((before[key] ?? null) === (after[key] ?? null)) continue;
    if (before[key] !== undefined) b[key] = before[key];
    if (after[key] !== undefined) a[key] = after[key];
  }
  return { before: b, after: a };
}

export const IMAGE_META: Record<ImageKey, { label: string; hint: string }> = {
  home: { label: "Imagem do topo da página inicial", hint: "Até 1600 px de largura, no mínimo 800 px." },
  alunos: { label: "Imagem do topo da página de alunos", hint: "Até 1600 px de largura, no mínimo 800 px." },
  escolas: { label: "Imagem do topo da página de escolas e empresas", hint: "Até 1600 px de largura, no mínimo 800 px." },
  lojas: { label: "Imagem do topo da página de lojas", hint: "Até 1600 px de largura, no mínimo 800 px." },
  og: { label: "Imagem de compartilhamento", hint: "Aparece quando o link do site é compartilhado. Vira 1200 × 630 px; envie uma imagem de pelo menos esse tamanho." },
};

export const HERO_MAX_WIDTH = 1600;
export const HERO_MIN_WIDTH = 800;
export const SHARE_WIDTH = 1200;
export const SHARE_HEIGHT = 630;
export const SITE_IMAGE_MAX_BYTES = 4 * 1024 * 1024;
export const ALT_MAX = 160;

/** The hero picture of a page as the UI needs it (`src` through the public asset route), or undefined to keep the illustration. */
export function heroImageOf(site: ResolvedSite, page: CopyPage): { src: string; alt: string } | undefined {
  const image = site.images[page];
  return image ? { src: imageUrl(image.file), alt: image.alt ?? "" } : undefined;
}
