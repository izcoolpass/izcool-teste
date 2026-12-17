import { AREAS, type RouteRule } from "@/shared/domain/access";

const PUBLIC = { kind: "public" } as const;
const SESSION = { kind: "session" } as const;

/**
 * THE route-access map (plan Phase 3). Every page and route handler under src/app must match an
 * explicit entry — tests/unit/shared/route-access.test.ts diffs this list against the filesystem.
 * The proxy uses it for the cheap "signed in at all?" redirect; the real check is `requireActor`
 * in every page, action and handler (Next.js: Server Functions must verify auth themselves).
 */
export const ROUTE_ACCESS: readonly RouteRule[] = [
  // Public
  { prefix: "/", access: PUBLIC },
  { prefix: "/login", access: PUBLIC },
  { prefix: "/ativar", access: PUBLIC },
  { prefix: "/esqueci-senha", access: PUBLIC },
  { prefix: "/convite/pendente", access: PUBLIC },
  { prefix: "/auth/confirm", access: PUBLIC },
  { prefix: "/link-expirado", access: PUBLIC },
  { prefix: "/termos", access: PUBLIC },
  { prefix: "/termos/proxima", access: PUBLIC }, // D126: the scheduled version, read-only
  { prefix: "/acesso-negado", access: PUBLIC },
  { prefix: "/muitas-tentativas", access: PUBLIC },
  { prefix: "/manutencao", access: PUBLIC },
  { prefix: "/manifest.webmanifest", access: PUBLIC },
  { prefix: "/balcao", access: PUBLIC }, // D139: the attendant's counter link /balcao/<code>; no session by design, the link, device cookie, personal code and shift are checked in each page, action and handler
  { prefix: "/design-system", access: PUBLIC }, // renders notFound() unless APP_ENV=local
  { prefix: "/robots.txt", access: PUBLIC },
  { prefix: "/sitemap.xml", access: PUBLIC }, // D124: the marketing pages (empty on every other address)
  { prefix: "/site", access: PUBLIC }, // D124: the marketing site; the marketing address rewrites its clean URLs here
  { prefix: "/api/cron", access: PUBLIC }, // Bearer CRON_SECRET, checked in the handler
  { prefix: "/api/push/signal", access: PUBLIC }, // D155: the service worker's displayed/clicked count; signed send id, no cookie, rate-limited per IP
  { prefix: "/api/error-report", access: PUBLIC }, // D164: "Enviar ao suporte" on an error; JSON only, rate-limited per account or IP
  { prefix: "/api/health", access: PUBLIC }, // uptime monitors; answers only status, commit and environment
  { prefix: "/api/site-assets", access: PUBLIC }, // D130: images of the marketing site; only file names the server writes are served
  { prefix: "/api/brand-icon", access: PUBLIC }, // D131: the icon of an address slot, uploaded or the shipped default
  { prefix: "/favicon.ico", access: PUBLIC }, // D131: answers with the 32 px icon of the address (the proxy matcher skips it)
  // Rewrites declared in next.config.ts (no file under src/app): the browser reaches Sentry and PostHog
  // through our own origin. Both are also excluded from the proxy matcher, so these entries are the fail-closed backstop.
  { prefix: "/monitoring", access: PUBLIC }, // Sentry tunnel
  { prefix: "/sentry-tunnel", access: PUBLIC }, // Sentry managed tunnel handler (src/app/sentry-tunnel/route.ts)
  { prefix: "/ingest", access: PUBLIC }, // PostHog reverse proxy

  // Signed in, no profile required
  { prefix: "/ativar/concluir", access: SESSION },
  { prefix: "/convite", access: SESSION },
  { prefix: "/redefinir-senha", access: SESSION },
  { prefix: "/escolher-perfil", access: SESSION },
  { prefix: "/convites", access: SESSION }, // D175: role invitations to accept or decline
  { prefix: "/conta", access: SESSION },
  { prefix: "/avisos", access: SESSION }, // D155: redirects to the inbox of the active area
  { prefix: "/aceite", access: SESSION }, // D126: legal documents to accept; any signed-in role

  // Areas
  { prefix: "/admin", access: { kind: "area", areas: ["admin"] } },
  { prefix: "/rede", access: { kind: "area", areas: ["rede"] } },
  { prefix: "/instituicao", access: { kind: "area", areas: ["escola"] } },
  { prefix: "/parceiro", access: { kind: "area", areas: ["parceiro"] } },
  { prefix: "/carteirinha", access: { kind: "area", areas: ["membro"] } },
  { prefix: "/verificacao", access: { kind: "area", areas: ["rede", "escola", "parceiro", "membro"] } }, // D154; opens at aal1, requireActor in the page
  { prefix: "/api/fotos", access: { kind: "area", areas: ["membro", "escola"] } }, // D90; requireActor in the handler
  { prefix: "/api/logos", access: { kind: "area", areas: AREAS } }, // D91; requireActor in the handler
  { prefix: "/api/parceiros", access: { kind: "area", areas: AREAS } }, // D102; requireActor in the handler
];
