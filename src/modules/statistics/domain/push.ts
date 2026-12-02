/** D155: push and notice statistics. Pure shaping of the counters the SQL returns. */

export const PUSH_SOURCES = ["system", "platform_notice", "school_notice", "offer", "birthday", "winback"] as const;
export type PushSource = (typeof PUSH_SOURCES)[number];

export const PUSH_SOURCE_LABEL: Record<PushSource, string> = {
  system: "Sistema",
  platform_notice: "Comunicados",
  school_notice: "Avisos da escola",
  offer: "Ofertas",
  birthday: "Aniversário",
  winback: "Reconquista",
};

/** The sources a store can have (its offers and the automatic pushes). */
export const STORE_PUSH_SOURCES: readonly PushSource[] = ["offer", "birthday", "winback"];

export interface PushCounters {
  sends: number;
  recipients: number;
  pushQueued: number;
  skippedCap: number;
  devicesTargeted: number;
  delivered: number;
  failed: number;
  removed: number;
  displayed: number;
  clicked: number;
  readInInbox: number;
}

export type PushSourceRow = PushCounters & { source: PushSource; label: string };

export const emptyCounters = (): PushCounters => ({
  sends: 0, recipients: 0, pushQueued: 0, skippedCap: 0, devicesTargeted: 0, delivered: 0, failed: 0, removed: 0, displayed: 0, clicked: 0, readInInbox: 0,
});

export function sumCounters(rows: readonly PushCounters[]): PushCounters {
  const total = emptyCounters();
  for (const r of rows) for (const k of Object.keys(total) as (keyof PushCounters)[]) total[k] += r[k];
  return total;
}

/** One row per wanted source, in order, zero-filled; rows of other sources are dropped. */
export function shapeSources(rows: readonly ({ source: string } & PushCounters)[], wanted: readonly PushSource[] = PUSH_SOURCES): PushSourceRow[] {
  return wanted.map((source) => ({ ...emptyCounters(), ...rows.find((r) => r.source === source), source, label: PUSH_SOURCE_LABEL[source] }));
}

/** null when the base is 0 (the screen shows "—"). */
export const rate = (part: number, base: number): number | null => (base > 0 ? part / base : null);

export function pushRates(c: PushCounters) {
  return {
    delivered: rate(c.delivered, c.devicesTargeted),
    displayed: rate(c.displayed, c.delivered),
    clicked: rate(c.clicked, c.delivered),
    read: rate(c.readInInbox, c.recipients),
  };
}

export interface PushDevices {
  devices: number;
  accountsWithDevice: number;
  activeAccounts: number;
  promotionsOff: number;
}

export interface PushSchoolRow {
  id: string;
  name: string;
  sends: number;
  delivered: number;
  clicked: number;
}

/** What a screen shows. `devices` is null where it does not apply (a store); `topSchools` is platform-wide only. */
export interface PushData {
  totals: PushCounters;
  sources: PushSourceRow[];
  devices: PushDevices | null;
  topSchools: PushSchoolRow[];
}
