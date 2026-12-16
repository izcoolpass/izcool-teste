import { cookies } from "next/headers";
import { cache, Suspense, type ReactNode } from "react";
import { profileLabel, recordVisit, requireActor, type Actor } from "@/modules/identity";
import { inboxScopeOf, unreadNotificationCount } from "@/modules/notifications";
import { memberPendingWork, schoolPendingWork } from "@/modules/membership";
import { platformPendingWork, storePendingWork } from "@/modules/partners";
import { closurePendingWork } from "@/modules/support";
import { navFor, PENDING_ROUTE, pendingByHref, pendingTotal, withBadges, type PendingByHref, type PendingWork } from "@/shared/config/navigation";
import type { Area } from "@/shared/domain/access";
import type { ClientKind } from "@/shared/domain/client-terms";
import { log } from "@/shared/infrastructure/logger";
import { CountBubble } from "@/shared/ui/badge";
import { Skeleton } from "@/shared/ui/feedback";
import { MemberShell } from "@/shared/ui/shell/member-shell";
import { MobileMenu } from "@/shared/ui/shell/mobile-nav";
import { PanelShell } from "@/shared/ui/shell/panel-shell";
import { isSidebarCollapsed, SIDEBAR_COOKIE } from "@/shared/ui/shell/sidebar-state";
import { RefreshOnFocus } from "@/shared/ui/refresh-on-focus";
import { AccountMenu } from "./account-menu";
import { ImpersonationBanner } from "./impersonation-banner";
import { NotificationBell } from "./notification-bell";

/** The active profile's school or network; `requireActor` is cached, so this shares the page's check. */
async function ScopeName({ area }: { area: Area }) {
  const name = (await requireActor(area)).profile.scopeName;
  // The sidebar and the top bar truncate long names; the title shows the whole one.
  return <span title={name}>{name}</span>;
}

/** The active profile under the tenant name in the sidebar: "Coordenação", "Loja parceira". */
async function ProfileRole({ area }: { area: Area }) {
  return profileLabel((await requireActor(area)).profile);
}

async function AccountFooter({ area }: { area: Area }) {
  return <AccountMenu actor={await requireActor(area)} />;
}

/** D174: one person a day. Coming back to the tab refreshes the shell, so a tab left open for days counts too. */
async function Visit({ area }: { area: Area }) {
  await recordVisit(await requireActor(area));
  return null;
}

/** What waits on the active profile, per area. The network area only has its notifications. */
const withUnread = (load: ((actor: Actor) => Promise<PendingWork>) | null, kind: "unreadSchool" | "unreadNetwork" | "unreadStore" | "unreadNotifications") => async (actor: Actor): Promise<PendingWork> => {
  const [work, unread] = await Promise.all([load ? load(actor) : {}, unreadNotificationCount(inboxScopeOf(actor))]);
  return { ...work, [kind]: unread }; // D155: the staff bell rides the same load as the menu marks
};

const PENDING_WORK: Partial<Record<Area, (actor: Actor) => Promise<PendingWork>>> = {
  admin: async (actor) => {
    const [stores, closures] = await Promise.all([platformPendingWork(actor), closurePendingWork(actor)]);
    return { ...stores, ...closures };
  },
  escola: withUnread(schoolPendingWork, "unreadSchool"),
  rede: withUnread(null, "unreadNetwork"),
  parceiro: withUnread(storePendingWork, "unreadStore"),
  // D145: the bell counts what the ACTIVE profile's inbox shows (overrides memberPendingWork's account-wide count).
  membro: memberPendingWork,
};

/**
 * One load per request, shared by every mark of the shell. The gate stays outside the `try` (its
 * redirects must go through); a failed count only means no marks, never a broken page.
 */
const pendingFor = cache(async (area: Area): Promise<PendingByHref> => {
  const actor = await requireActor(area);
  const load = PENDING_WORK[area];
  if (!load) return {};
  try {
    return pendingByHref(await load(actor));
  } catch (error) {
    log.warn("navigation marks unavailable", { area }, error);
    return {};
  }
});

/** The mark of one entry, or (without `href`) of the whole menu. Renders nothing when nothing waits. */
async function PendingMark({ area, href }: { area: Area; href: string | null }) {
  const byHref = await pendingFor(area);
  const actor = await requireActor(area);
  return <CountBubble count={href === null ? pendingTotal(byHref, navFor(area, actor.profile.clientKind)) : (byHref[href] ?? 0)} />;
}

/** D145: the bell of the member shell; the count comes from the same load as the menu marks. */
async function BellLink({ area }: { area: BellArea }) {
  const href = BELL_ROUTE[area];
  const byHref = await pendingFor(area);
  return <NotificationBell href={href} count={byHref[href] ?? 0} />;
}

const BELL_ROUTE = {
  membro: PENDING_ROUTE.unreadNotifications,
  escola: PENDING_ROUTE.unreadSchool,
  rede: PENDING_ROUTE.unreadNetwork,
  parceiro: PENDING_ROUTE.unreadStore,
} as const;
type BellArea = keyof typeof BELL_ROUTE;

const nameFallback = <Skeleton className="mt-1 h-3 w-28" />;
const roleFallback = <Skeleton className="h-3 w-20" />;
const footerFallback = (
  <span className="flex flex-col gap-2 px-3 py-1">
    <Skeleton className="h-4 w-32" />
    <Skeleton className="h-9 w-full" />
  </span>
);

/**
 * Shell for one area. The frame (navigation from config) is drawn at once; what depends on the
 * actor (name, account, marks of waiting work) streams in. The frame shows no data, so it needs no
 * gate of its own: every page calls `requireActor` (layouts are not re-run on client navigation, so
 * they can never be the gate; actions that change a count revalidate the area's layout, and coming
 * back to the tab refreshes the page and the marks, for work that someone else created meanwhile).
 */
export async function AreaLayout({ area, wide = false, clientKind = null, children }: {
  area: Area;
  /** Wider content column, for list-heavy areas. */
  wide?: boolean;
  /** D143: the school area of a company shows its own menu words. */
  clientKind?: ClientKind | null;
  children: ReactNode;
}) {
  const name = (
    <Suspense fallback={nameFallback}>
      <ScopeName area={area} />
    </Suspense>
  );
  const footer = (
    <Suspense fallback={footerFallback}>
      <AccountFooter area={area} />
    </Suspense>
  );
  const mark = (href: string | null) => (
    <Suspense fallback={null}>
      <PendingMark area={area} href={href} />
    </Suspense>
  );
  const nav = navFor(area, clientKind);
  const groups = withBadges(nav, mark);
  const menuMark = groups === nav ? null : mark(null);
  const banner = (
    <Suspense fallback={null}>
      <Visit area={area} />
      <ImpersonationBanner area={area} />
    </Suspense>
  );
  if (area === "membro") {
    return (
      <>
      {banner}
      <MemberShell
        schoolName={name}
        topRight={
          <>
            <Suspense fallback={<NotificationBell href={BELL_ROUTE.membro} count={0} />}>
              <BellLink area="membro" />
            </Suspense>
            <MobileMenu title={name} groups={groups} footer={footer} mark={menuMark} />
          </>
        }
        // The bell replaces the "Avisos" tab; the ☰ menu still lists it.
        tabs={groups.flatMap((g) => g.items).filter((i) => i.href !== PENDING_ROUTE.unreadNotifications)}
      >
        <RefreshOnFocus />
        {children}
      </MemberShell>
      </>
    );
  }
  const bellArea = area in BELL_ROUTE ? (area as BellArea) : null;
  const collapsed = isSidebarCollapsed((await cookies()).get(SIDEBAR_COOKIE)?.value);
  return (
    <>
    {banner}
    <PanelShell
      tenantName={name} roleName={<Suspense fallback={roleFallback}><ProfileRole area={area} /></Suspense>}
      groups={groups} footer={footer} menuMark={menuMark} wide={wide} collapsed={collapsed}
      topRight={bellArea ? <Suspense fallback={<NotificationBell href={BELL_ROUTE[bellArea]} count={0} />}><BellLink area={bellArea} /></Suspense> : undefined}
    >
      <RefreshOnFocus />
      {children}
    </PanelShell>
    </>
  );
}
