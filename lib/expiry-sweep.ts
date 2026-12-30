import { listingStatus, type Opportunity } from "./domain";
import { archiveStatements, reopenStatements, type PriorOpportunityRow } from "./archive";
import { db, type Statement } from "./database";

type SweepArg = string | number | null;

export type ExpirySweepResult = {
  now: string;
  scanned: number;
  open: number;
  closed: number;
  newlyArchived: number;
  reopened: number;
  archiveExpired: number;
  archiveDelisted: number;
  archiveTotal: number;
};

export type ExpirySweepStore = {
  all(sql: string, ...args: SweepArg[]): Promise<Record<string, unknown>[]>;
  batch(statements: Statement[]): Promise<unknown>;
};

export type ExpirySweepDeps = {
  now?: number | string;
  store?: ExpirySweepStore;
};

type LiveRow = PriorOpportunityRow & { source: string };
type ArchiveRow = { id: string; source: string; closeReason: string | null };

function toLiveRow(row: Record<string, unknown>): LiveRow {
  return {
    id: String(row.id),
    source: String(row.source),
    program_id: typeof row.program_id === "string" ? row.program_id : null,
    data: String(row.data),
  };
}

function toArchiveRow(row: Record<string, unknown>): ArchiveRow {
  return {
    id: String(row.id),
    source: String(row.source),
    closeReason: typeof row.closeReason === "string" ? row.closeReason : null,
  };
}

function isoNow(now?: number | string): string {
  const value = now === undefined ? Date.now() : typeof now === "number" ? now : Date.parse(now);
  if (!Number.isFinite(value)) throw new Error(`Invalid expiry sweep time: ${String(now)}`);
  return new Date(value).toISOString();
}

function parseOpportunity(data: unknown): Opportunity | null {
  if (typeof data !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(data);
    if (!parsed || typeof parsed !== "object" || !("id" in parsed && typeof parsed.id === "string")) return null;
    return parsed as Opportunity;
  } catch {
    return null;
  }
}

// Database-only sweep: every live listing is checked against listingStatus at `now`.
// Closed listings are upserted into opportunity_archive as 'expired' (existing
// firstSeen/closeReason win), archived listings that are current and no longer Closed
// are reopened by deleting their archive row, and live opportunities are never deleted.
// Existing delisted archive rows are left untouched. One combined batch per sweep.
export async function sweepExpiredOpportunities(deps: ExpirySweepDeps = {}): Promise<ExpirySweepResult> {
  const now = isoNow(deps.now);
  const store: ExpirySweepStore = deps.store ?? await db();
  const [liveRaw, archiveRaw] = await Promise.all([
    store.all("SELECT id, source, program_id, data FROM opportunities"),
    store.all("SELECT id, source, closeReason FROM opportunity_archive"),
  ]);
  const liveRows: LiveRow[] = liveRaw.map(toLiveRow);
  const archiveRows: ArchiveRow[] = archiveRaw.map(toArchiveRow);

  const liveBySource = new Map<string, { prior: PriorOpportunityRow[]; current: Opportunity[] }>();
  const archivedBySource = new Map<string, Map<string, string | null>>();
  let archiveExpired = 0;
  let archiveDelisted = 0;
  let archiveTotal = archiveRows.length;
  for (const row of archiveRows) {
    const source = String(row.source);
    const id = String(row.id);
    let archived = archivedBySource.get(source);
    if (!archived) archivedBySource.set(source, archived = new Map());
    archived.set(id, row.closeReason);
    if (row.closeReason === "expired") archiveExpired++;
    else if (row.closeReason === "delisted") archiveDelisted++;
  }

  const result: ExpirySweepResult = {
    now,
    scanned: liveRows.length,
    open: 0,
    closed: 0,
    newlyArchived: 0,
    reopened: 0,
    archiveExpired,
    archiveDelisted,
    archiveTotal,
  };

  // Invalid JSON rows are skipped entirely: not counted open/closed and not archived.
  for (const row of liveRows) {
    const item = parseOpportunity(row.data);
    if (!item) continue;
    const source = String(row.source);
    let group = liveBySource.get(source);
    if (!group) liveBySource.set(source, group = { prior: [], current: [] });
    group.prior.push({ id: String(row.id), program_id: row.program_id, data: String(row.data) });
    group.current.push(item);
    if (listingStatus(item, now) === "Closed") result.closed++;
    else result.open++;
  }

  const statements: Statement[] = [];
  for (const [source, group] of liveBySource) {
    const archived = archivedBySource.get(source) ?? new Map<string, string | null>();
    const reopen = reopenStatements(source, [...archived.keys()], group.current, now);
    const archive = archiveStatements(source, group.prior, group.current, now);
    statements.push(...reopen.statements, ...archive);
    result.reopened += reopen.reopened.length;
    for (const id of reopen.reopened) {
      const reason = archived.get(id);
      archived.delete(id);
      result.archiveTotal--;
      if (reason === "expired") result.archiveExpired--;
      else if (reason === "delisted") result.archiveDelisted--;
    }
    for (const item of group.current) {
      if (listingStatus(item, now) !== "Closed" || archived.has(item.id)) continue;
      archived.set(item.id, "expired");
      result.newlyArchived++;
      result.archiveExpired++;
      result.archiveTotal++;
    }
  }

  if (statements.length) await store.batch(statements);
  return result;
}
