import "server-only";
import { sql } from "drizzle-orm";
import { withUserTransaction, type SessionIdentity } from "@/shared/infrastructure/db/session";
import type { NetworkAdminDetail, NetworkRow } from "../application/read-models";

/** D146 — read side for the super admin (RLS lets the super admin read networks, schools, assignments and accounts). */

type NetworkRecord = { id: string; name: string; slug: string; status: NetworkRow["status"]; units: number; admins: number };

const toRow = (r: NetworkRecord): NetworkRow => ({ id: r.id, name: r.name, slug: r.slug, status: r.status, units: r.units, admins: r.admins });

const COUNTS = sql`
  (select count(*)::int from app.schools s where s.network_id = n.id) as units,
  (select count(*)::int from app.role_assignments ra where ra.network_id = n.id and ra.role = 'network_admin' and ra.status = 'active') as admins`;

export async function listNetworks(viewer: SessionIdentity): Promise<NetworkRow[]> {
  return withUserTransaction(viewer, async (tx) => {
    const rows = await tx.execute<NetworkRecord>(sql`select n.id, n.name, n.slug, n.status::text as status, ${COUNTS} from app.networks n order by n.name`);
    return rows.map(toRow);
  });
}

export async function networkAdminDetail(viewer: SessionIdentity, networkId: string): Promise<NetworkAdminDetail | null> {
  return withUserTransaction(viewer, async (tx) => {
    const [[network], schools, admins] = await Promise.all([
      tx.execute<NetworkRecord & { created_at: string }>(sql`select n.id, n.name, n.slug, n.status::text as status, n.created_at::text as created_at, ${COUNTS} from app.networks n where n.id = ${networkId}::uuid`),
      tx.execute<{ id: string; name: string; status: NetworkAdminDetail["schools"][number]["status"] }>(sql`select id, name, status::text as status from app.schools where network_id = ${networkId}::uuid order by name`),
      tx.execute<{ account_id: string; full_name: string; email: string; status: "invited" | "active" | "suspended"; other_roles: number }>(sql`
        select a.id as account_id, a.full_name, a.email::text as email, a.status::text as status,
               (select count(*)::int from app.role_assignments o
                 where o.account_id = a.id and o.status = 'active' and not (o.role = 'network_admin' and o.network_id = ${networkId}::uuid))
               + (select count(*)::int from app.members m where m.account_id = a.id) as other_roles
          from app.role_assignments ra join app.accounts a on a.id = ra.account_id
         where ra.network_id = ${networkId}::uuid and ra.role = 'network_admin' and ra.status = 'active'
         order by a.full_name`),
    ]);
    if (!network) return null;
    return {
      ...toRow(network),
      createdAt: network.created_at,
      schools,
      adminRows: admins.map((a) => ({ accountId: a.account_id, fullName: a.full_name, email: a.email, accountStatus: a.status, otherRoles: a.other_roles })),
    };
  });
}
