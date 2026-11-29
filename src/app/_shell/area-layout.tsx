import { cache, Suspense, type ReactNode } from "react";
import { requireActor, type Actor } from "@/modules/identity";
import { memberPendingWork, schoolPendingWork } from "@/modules/membership";
import { platformPendingWork, storePendingWork } from "@/modules/partners";
import { navFor, PENDING_ROUTE, pendingByHref, pendingTotal, withBadges, type PendingByHref, type PendingWork } from "@/shared/config/navigation";
import type { Area } from "@/shared/domain/access";
import type { ClientKind } from "@/shared/domain/client-terms";
import { log } from "@/shared/infrastructure/logger";
import { CountBubble } from "@/shared/ui/badge";
import { Skeleton } from "@/shared/ui/feedback";
import { MemberShell } from "@/shared/ui/shell/member-shell";
import { MobileMenu } from "@/shared/ui/shell/mobile-nav";
import { PanelShell } from "@/shared/ui/shell/panel-shell";
import { RefreshOnFocus } from "@/shared/ui/refresh-on-focus";
import { AccountMenu } from "./account-menu";
import { NotificationBell } from "./notification-bell";

/** The active profile's school or network; `requireActor` is cached, so this shares the page's check. */
async function ScopeName({ area }: { area: Area }) {
  return (await requireActor(area)).profile.scopeName;
}

async function AccountFooter({ area }: { area: Area }) {
  return <AccountMenu actor={await requireActor(area)} />;
}

/** What waits on the active profile, per area. The network area has no work of its own to mark. */
const PENDING_WORK: Partial<Record<Area, (actor: Actor) => Promise<PendingWork>>> = {
  admin: platformPendingWork,
  escola: schoolPendingWork,
  parceiro: storePendingWork,
  membro: memberPendingWork, // D145: the unread notices ride the same transaction as the photo mark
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
async function BellLink() {
  const byHref = await pendingFor("membro");
  return <NotificationBell count={byHref[PENDING_ROUTE.unreadNotifications] ?? 0} />;
}

const nameFallback = <Skeleton className="mt-1 h-3 w-28" />;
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
export function AreaLayout({ area, wide = false, clientKind = null, children }: {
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
  if (area === "membro") {
    return (
      <MemberShell
        schoolName={name}
        topRight={
          <>
            <Suspense fallback={<NotificationBell count={0} />}>
              <BellLink />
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
    );
  }
  return (
    <PanelShell tenantName={name} groups={groups} footer={footer} menuMark={menuMark} wide={wide}>
      <RefreshOnFocus />
      {children}
    </PanelShell>
  );
}
