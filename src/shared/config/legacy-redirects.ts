const memberPages = (old: string, kind: "student" | "employee") =>
  ["", "/novo", "/importar", "/importar/modelo"].map((page) => [`${old}${page}`, `/instituicao/membros${page}?tipo=${kind}`] as const);

/**
 * D171 — the addresses before `/instituicao`. Old bookmarks, e-mails already sent and links stored in
 * `app.notifications` keep working; the query string (filters, tabs) travels along. First match wins.
 * Temporary (307) until production is stable on the new map (BACKLOG): a browser keeps a permanent one for good,
 * and would send people to missing pages after a rollback.
 */
const MOVED: ReadonlyArray<readonly [from: string, to: string]> = [
  ["/admin/escolas/:path*", "/admin/instituicoes/:path*"],
  ["/admin/avisos", "/admin/notificacoes"],
  ["/admin/planos/:path*", "/admin/financeiro/planos/:path*"],
  ["/admin/retencao", "/admin/seguranca/retencao"],
  ["/admin/auditoria", "/admin/seguranca/auditoria"],
  ["/admin/documentos/:path*", "/admin/seguranca/documentos/:path*"],
  ["/admin/marca", "/admin/site?aba=icones"],
  ...memberPages("/escola/alunos", "student"),
  ["/escola/alunos/:path*", "/instituicao/membros/:path*"],
  ...memberPages("/escola/funcionarios", "employee"),
  ["/escola/funcionarios/:path*", "/instituicao/membros/:path*"],
  ["/escola/moderacao", "/instituicao/fotos"],
  ["/escola/config", "/instituicao/configuracoes"],
  ["/escola/:path*", "/instituicao/:path*"],
  ["/parceiro/escolas", "/parceiro/instituicoes"],
  ["/api/lojas/:path*", "/api/parceiros/:path*"],
];

const TAIL = "/:path*";

/** Each section root gets its own rule first: with an empty `:path*`, Vercel answers `/instituicao/`, and the menu misses the page. */
export const LEGACY_REDIRECTS = MOVED.flatMap(([from, to]) => (from.endsWith(TAIL) ? [[from.slice(0, -TAIL.length), to.slice(0, -TAIL.length)], [from, to]] : [[from, to]])).map(
  ([source, destination]) => ({ source: source!, destination: destination!, permanent: false }),
);
