import { PARTNERS_PAGE_SIZE, listPartners } from "@/modules/partners";
import { PAGE_SIZE, listNetworks, listSchools, listSchoolsQuery } from "@/modules/tenancy";
import type { AudienceOptions } from "@/modules/notifications";

const MAX_PAGES = 10; // 200 entries: the same ceiling as the audience (MAX_AUDIENCE_IDS)

/** Every page of a paged admin list, the first read telling how many pages follow (a few reads, never one per row). */
async function allPages<T>(read: (page: number) => Promise<{ rows: T[]; total: number }>, pageSize: number): Promise<T[]> {
  const first = await read(1);
  const pages = Math.min(MAX_PAGES, Math.ceil(first.total / pageSize));
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => read(i + 2)));
  return [first, ...rest].flatMap((p) => p.rows);
}

/** The lists the audience picker chooses from, read as the signed-in super admin. */
export async function audienceLists(accountId: string): Promise<Omit<AudienceOptions, "account">> {
  const viewer = { accountId };
  const [schools, networks, partners] = await Promise.all([
    allPages((page) => listSchools(viewer, listSchoolsQuery.parse({ page })), PAGE_SIZE),
    listNetworks(viewer),
    allPages((page) => listPartners(viewer, { q: "", status: "", page }), PARTNERS_PAGE_SIZE),
  ]);
  return {
    schools: schools.map((s) => ({ id: s.id, name: s.name })),
    networks: networks.map((n) => ({ id: n.id, name: n.name })),
    partners: partners.map((p) => ({ id: p.id, name: p.tradeName })),
  };
}
