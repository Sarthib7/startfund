import { listingStatus, type Opportunity } from "./domain";
import type { Statement } from "./database";

export type PriorOpportunityRow = { id: string; program_id: string | null; data: string };

// firstSeen and closeReason are deliberately absent from DO UPDATE SET: the first
// observation and the first close reason win; re-archiving only refreshes data/lastSeen/closedAt.
const upsert = `INSERT INTO opportunity_archive (id,source,program_id,data,firstSeen,lastSeen,closedAt,closeReason)
 VALUES (?,?,?,?,?,?,?,?)
 ON CONFLICT(id,source) DO UPDATE SET program_id=excluded.program_id,data=excluded.data,lastSeen=excluded.lastSeen,closedAt=excluded.closedAt`;

// Rows that vanished from the feed are archived as 'delisted'; rows still present but
// Closed per listingStatus are archived as 'expired'. Returned as statements so callers
// can splice them into an existing batch and keep archiving transactional with the refresh.
export function archiveStatements(source: string, priorRows: PriorOpportunityRow[], currentRows: Opportunity[], now: string): Statement[] {
  const statements: Statement[] = [];
  const current = new Set(currentRows.map(item => item.id));
  for (const row of priorRows)
    if (!current.has(row.id))
      statements.push({ sql: upsert, args: [row.id, source, row.program_id, row.data, now, now, now, "delisted"] });
  for (const item of currentRows)
    if (listingStatus(item, now) === "Closed")
      statements.push({ sql: upsert, args: [item.id, source, item.programId ?? null, JSON.stringify(item), now, now, now, "expired"] });
  return statements;
}

// An archived listing that reappears in the feed and is no longer Closed is live again:
// delete its archive row so opportunity_archive stays exactly the currently-closed set.
// Returned as statements plus the reopened ids so callers splice them into the refresh batch.
export function reopenStatements(source: string, archivedIds: string[], currentRows: Opportunity[], now: string): { statements: Statement[]; reopened: string[] } {
  const archived = new Set(archivedIds);
  const statements: Statement[] = [];
  const reopened: string[] = [];
  for (const item of currentRows)
    if (archived.has(item.id) && listingStatus(item, now) !== "Closed") {
      statements.push({ sql: "DELETE FROM opportunity_archive WHERE id=? AND source=?", args: [item.id, source] });
      reopened.push(item.id);
    }
  return { statements, reopened };
}

export async function archiveDropped(db: { batch(statements: Statement[]): Promise<void> }, source: string, priorRows: PriorOpportunityRow[], currentRows: Opportunity[], now: string) {
  const statements = archiveStatements(source, priorRows, currentRows, now);
  if (statements.length) await db.batch(statements);
  return statements.length;
}
