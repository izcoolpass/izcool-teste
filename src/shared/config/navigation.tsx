import { Activity, BadgeDollarSign, BarChart3, Bell, Briefcase, Building2, Camera, CreditCard, FileText, Globe, History, Inbox, KeyRound, LayoutDashboard, MapPin, Megaphone, Network, ScanLine, School, ScrollText, Settings, ShieldAlert, ShieldCheck, Store, Ticket, UserRound, UserRoundX, UserSearch, Users, UsersRound, Wallet } from "lucide-react";
import type { ReactNode } from "react";
import type { Area } from "@/shared/domain/access";
import type { ClientKind } from "@/shared/domain/client-terms";
import type { NavGroup, NavItem } from "@/shared/ui/shell/nav-link";

/**
 * The entry each kind of waiting work marks. A kind exists only where something really waits on the
 * profile that sees the entry (the modules count them, scoped by the active profile).
 */
export const PENDING_ROUTE = {
  // D171: one entry stands for the three member queues; its mark is their sum.
  photos: "/instituicao/moderacao",
  changeRequests: "/instituicao/moderacao",
  dependentRequests: "/instituicao/moderacao",
  offersToReview: "/instituicao/ofertas",
  partnershipInvites: "/parceiro/instituicoes",
  offersReturned: "/parceiro/ofertas",
  storesAwaiting: "/admin/parceiros",
  closureRequests: "/admin/encerramentos", // D163
  ownPhoto: "/carteirinha/foto",
  unreadNotifications: "/carteirinha/notificacoes", // D145
  unreadSchool: "/instituicao/notificacoes", // D155: the staff inboxes
  unreadNetwork: "/rede/notificacoes",
  unreadStore: "/parceiro/notificacoes",
} as const satisfies Record<string, NavItem["href"]>;

export type PendingKind = keyof typeof PENDING_ROUTE;
export type PendingWork = Partial<Record<PendingKind, number>>;
/** Entry href → how many things wait there. Entries with nothing waiting are absent. */
export type PendingByHref = Readonly<Record<string, number>>;

const MARKABLE: ReadonlySet<string> = new Set(Object.values(PENDING_ROUTE));

/** Counts by kind → counts by entry. Anything that is not a positive whole number means "no mark". */
export function pendingByHref(work: PendingWork): PendingByHref {
  const byHref: Record<string, number> = {};
  for (const kind of Object.keys(PENDING_ROUTE) as PendingKind[]) {
    const count = Math.trunc(Number(work[kind] ?? 0));
    if (count > 0) byHref[PENDING_ROUTE[kind]] = (byHref[PENDING_ROUTE[kind]] ?? 0) + count;
  }
  return byHref;
}

/** Everything waiting behind one area's menu (the mark on the ☰ button). */
export function pendingTotal(byHref: PendingByHref, groups: readonly NavGroup[]): number {
  return groups.flatMap((g) => g.items).reduce((sum, item) => sum + (byHref[item.href] ?? 0), 0);
}

/**
 * Gives a badge to every entry that can have work waiting. Returns the SAME array when the area has
 * no such entry, so the caller can tell there is nothing to load.
 */
export function withBadges(groups: readonly NavGroup[], badgeFor: (href: string) => ReactNode): readonly NavGroup[] {
  const markable = (item: NavItem) => !item.soon && MARKABLE.has(item.href);
  if (!groups.some((g) => g.items.some(markable))) return groups;
  return groups.map((g) => ({ ...g, items: g.items.map((item) => (markable(item) ? { ...item, badge: badgeFor(item.href) } : item)) }));
}

/**
 * One navigation map per area (plan Phase 1: NAV_BY_ROLE). Each phase adds its screens here, and the
 * route-access test guarantees every href is a mapped route.
 */
export const NAV_BY_AREA: Record<Area, readonly NavGroup[]> = {
  admin: [
    { items: [{ href: "/admin", label: "Visão geral", icon: <LayoutDashboard />, exact: true }] },
    {
      title: "Rede",
      items: [
        { href: "/admin/instituicoes", label: "Instituições", icon: <Building2 /> },
        { href: "/admin/redes", label: "Redes", icon: <Network /> },
        { href: "/admin/parceiros", label: "Parceiros", icon: <Store /> },
        { href: "/admin/contas", label: "Contas", icon: <UserSearch /> },
        { href: "/admin/encerramentos", label: "Encerramentos", icon: <UserRoundX /> },
        { href: "/admin/notificacoes", label: "Notificações", icon: <Megaphone /> },
      ],
    },
    {
      title: "Financeiro",
      items: [
        { href: "/admin/financeiro", label: "Financeiro", icon: <Wallet />, exact: true },
        { href: "/admin/estatisticas", label: "Estatísticas", icon: <BarChart3 /> },
        { href: "/admin/financeiro/planos", label: "Planos e valores", icon: <BadgeDollarSign /> },
      ],
    },
    {
      title: "Site",
      items: [{ href: "/admin/site", label: "Site e marca", icon: <Globe /> }],
    },
    {
      title: "Segurança e conformidade",
      items: [
        { href: "/admin/seguranca", label: "Segurança", icon: <ShieldAlert />, except: ["/admin/seguranca/auditoria", "/admin/seguranca/documentos", "/admin/seguranca/retencao"] },
        { href: "/admin/seguranca/auditoria", label: "Auditoria", icon: <ScrollText /> },
        { href: "/admin/seguranca/documentos", label: "Documentos", icon: <FileText /> },
        { href: "/admin/sistema", label: "Sistema", icon: <Activity /> },
        { href: "/admin/seguranca/retencao", label: "Retenção de dados", icon: <ShieldCheck /> },
      ],
    },
  ],
  rede: [{ items: [{ href: "/rede", label: "Minhas unidades", icon: <LayoutDashboard />, exact: true }, { href: "/rede/notificacoes", label: "Notificações", icon: <Bell /> }] }],
  escola: [
    { items: [{ href: "/instituicao", label: "Painel", icon: <LayoutDashboard />, exact: true }] },
    {
      title: "Cadastro",
      items: [{ href: "/instituicao/membros", label: "Membros", icon: <Users /> }],
    },
    {
      title: "Para analisar",
      items: [
        { href: "/instituicao/moderacao", label: "Moderação", icon: <Inbox />, also: ["/instituicao/fotos", "/instituicao/solicitacoes", "/instituicao/dependentes"] },
      ],
    },
    {
      title: "Lojas e benefícios",
      items: [
        { href: "/instituicao/parceiros", label: "Lojas parceiras", icon: <Store /> },
        { href: "/instituicao/ofertas", label: "Ofertas das lojas", icon: <Ticket /> },
      ],
    },
    {
      title: "Escola",
      items: [
        { href: "/instituicao/estatisticas", label: "Estatísticas", icon: <BarChart3 /> },
        { href: "/instituicao/avisos", label: "Avisos", icon: <Megaphone /> },
        { href: "/instituicao/notificacoes", label: "Notificações", icon: <Bell /> },
        { href: "/instituicao/codigos", label: "Códigos de ativação", icon: <KeyRound /> },
        { href: "/instituicao/configuracoes", label: "Configurações", icon: <Settings /> },
      ],
    },
  ],
  parceiro: [
    { items: [{ href: "/parceiro", label: "Painel", icon: <LayoutDashboard />, exact: true }] },
    {
      title: "Atendimento",
      items: [
        { href: "/parceiro/balcao", label: "Balcão", icon: <ScanLine /> },
        { href: "/parceiro/historico", label: "Histórico", icon: <History /> },
        { href: "/parceiro/estatisticas", label: "Estatísticas", icon: <BarChart3 /> },
      ],
    },
    {
      title: "Benefícios",
      items: [
        { href: "/parceiro/ofertas", label: "Ofertas", icon: <Ticket /> },
        { href: "/parceiro/instituicoes", label: "Instituições parceiras", icon: <School /> },
      ],
    },
    {
      title: "Loja",
      items: [
        { href: "/parceiro/perfil", label: "Perfil da loja", icon: <Store /> },
        { href: "/parceiro/enderecos", label: "Endereços", icon: <MapPin /> },
        { href: "/parceiro/equipe", label: "Atendentes", icon: <UsersRound /> },
        { href: "/parceiro/notificacoes", label: "Notificações", icon: <Bell /> },
      ],
    },
  ],
  membro: [
    {
      title: "Usar",
      items: [
        { href: "/carteirinha", label: "Carteirinha", icon: <CreditCard />, exact: true },
        { href: "/carteirinha/beneficios", label: "Benefícios", icon: <Ticket /> },
        { href: "/carteirinha/historico", label: "Histórico", icon: <History /> },
        { href: "/carteirinha/notificacoes", label: "Avisos", icon: <Bell /> },
      ],
    },
    {
      title: "Cadastro",
      items: [
        { href: "/carteirinha/foto", label: "Foto", icon: <Camera /> },
        { href: "/carteirinha/dados", label: "Dados", icon: <UserRound /> },
        { href: "/carteirinha/dependentes", label: "Dependentes", icon: <Users /> },
      ],
    },
  ],
};

/**
 * D143 — a company's panel: students and employees are both "colaboradores", so one entry (the employee
 * registry) and the last group is "Empresa". Every other area and every school keep NAV_BY_AREA.
 */
const COMPANY_PANEL: readonly NavGroup[] = NAV_BY_AREA.escola.flatMap((group): NavGroup[] => {
  if (group.title === "Cadastro") return [{ ...group, items: [{ href: "/instituicao/membros", label: "Colaboradores", icon: <Briefcase /> }] }];
  if (group.title === "Escola") return [{ ...group, title: "Empresa" }];
  return [group];
});

export function navFor(area: Area, kind: ClientKind | null = null): readonly NavGroup[] {
  return area === "escola" && kind === "company" ? COMPANY_PANEL : NAV_BY_AREA[area];
}
