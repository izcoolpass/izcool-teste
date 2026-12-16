/** Product areas. Each active profile belongs to exactly one; each protected route to one or more. */
export const AREAS = ["admin", "rede", "escola", "parceiro", "membro"] as const;
export type Area = (typeof AREAS)[number];

export const AREA_HOME = {
  admin: "/admin",
  rede: "/rede",
  escola: "/instituicao",
  parceiro: "/parceiro",
  membro: "/carteirinha",
} as const satisfies Record<Area, string>;

export type RouteAccess =
  /** Anyone, signed in or not. */
  | { kind: "public" }
  /** Any signed-in session, before or without choosing a profile (invite, reset, profile picker). */
  | { kind: "session" }
  /** Only an active profile of one of these areas. */
  | { kind: "area"; areas: readonly Area[] };

export interface RouteRule {
  /** Path prefix, matched on segment boundaries ("/instituicao" matches "/instituicao/membros", not "/escolas"). */
  prefix: string;
  access: RouteAccess;
}

function matches(pathname: string, prefix: string): boolean {
  if (prefix === "/") return pathname === "/";
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** Longest matching prefix wins. No match ⇒ `null`, which callers treat as DENY (fail closed). */
export function findRouteRule(rules: readonly RouteRule[], pathname: string): RouteRule | null {
  let best: RouteRule | null = null;
  for (const rule of rules) {
    if (matches(pathname, rule.prefix) && (!best || rule.prefix.length > best.prefix.length)) best = rule;
  }
  return best;
}
