import { AsyncLocalStorage } from "node:async_hooks";
import { db, type Statement } from "./database";
import { listingStatus, type Opportunity } from "./domain";
import { escapeTelegramHtml, sendTelegram, telegramConfig, type TelegramDeps } from "./telegram";

// The crawler is the default actor; the internal fund-agent endpoint wraps its
// pipeline run in withPipelineActor("fund-agent") so additions it triggers are
// attributed to the fund agent instead of the crawler.
export const DEFAULT_PIPELINE_ACTOR = "startfund-crawler";
export const FUND_AGENT_ACTOR = "fund-agent";
const actors = new AsyncLocalStorage<string>();

export function currentPipelineActor(): string {
 return actors.getStore() || DEFAULT_PIPELINE_ACTOR;
}

export function withPipelineActor<T>(actor: string, work: () => T): T {
 return actors.run(actor.trim() || DEFAULT_PIPELINE_ACTOR, work);
}

// Only non-signal listings that are not closed are announced.
export function isNotifiableAddition(item: Opportunity, addedAt: string): boolean {
 return !item.signal && listingStatus(item, addedAt) !== "Closed";
}

// Builds the insert for one source refresh so it can run in the same batch as
// the source replacement. Baseline rows (first ever snapshot) are stored as
// already notified, and INSERT OR IGNORE keeps the table append-only.
export function opportunityAdditionStatement(input: {
 source: string;
 at: string;
 items: readonly Opportunity[];
 addedBy?: string;
 baseline?: boolean;
}): Statement | null {
 const baseline = input.baseline === true;
 const rows = input.items
  .filter((item) => isNotifiableAddition(item, input.at))
  .map((item) => [item.id, item.title, item.url, item.deadline ?? null]);
 if (!rows.length) return null;
 return {
  sql: `INSERT OR IGNORE INTO opportunity_additions (id,source,added_at,added_by,title,url,deadline,notified_at)
   SELECT json_extract(value,'$[0]'),?2,?3,?4,json_extract(value,'$[1]'),json_extract(value,'$[2]'),json_extract(value,'$[3]'),?5
   FROM json_each(?1)`,
  args: [JSON.stringify(rows), input.source, input.at, input.addedBy ?? currentPipelineActor(), baseline ? input.at : null],
 };
}

export type OpportunityAdditionRow = {
 id: string;
 source: string;
 added_at: string;
 added_by: string;
 title: string;
 url: string;
 deadline: string | null;
 notified_at: string | null;
};

export type OpportunityAdditionsNotificationResult = {
 sent: boolean;
 skipped?: string;
 total: number;
 notified: number;
 error?: string;
};

const listedLimit = 5;

export function opportunityAdditionsCard(rows: readonly OpportunityAdditionRow[]): string {
 const fundAgent = rows.filter((row) => row.added_by === FUND_AGENT_ACTOR).length;
 const crawlers = rows.length - fundAgent;
 const lines = [
  `🆕 <b>New funding opportunities</b> · <b>${rows.length}</b>`,
  `🤖 Fund Agent: <b>${fundAgent}</b> · 🕷 Crawlers: <b>${crawlers}</b>`,
 ];
 for (const row of rows.slice(0, listedLimit)) {
  const deadline = row.deadline ? ` · deadline <b>${escapeTelegramHtml(row.deadline.slice(0, 10))}</b>` : "";
  lines.push(
   `• <a href="${escapeTelegramHtml(row.url).replaceAll('"', "&quot;")}">${escapeTelegramHtml(row.title)}</a>` +
   ` · ${escapeTelegramHtml(row.source)}${deadline}`,
  );
 }
 if (rows.length > listedLimit) lines.push(`… and ${rows.length - listedLimit} more`);
 return lines.join("\n");
}

// Sends one compact card for every pending addition, then marks exactly those
// rows notified. A failed or unconfigured send leaves them pending for retry.
export async function notifyOpportunityAdditions(
 deps: TelegramDeps = {},
): Promise<OpportunityAdditionsNotificationResult> {
 const env = deps.env ?? process.env;
 if (!telegramConfig(env)) return { sent: false, skipped: "telegram not configured", total: 0, notified: 0 };
 const store = await db();
 const rows = (await store.all(
  `SELECT id,source,added_at,added_by,title,url,deadline,notified_at
   FROM opportunity_additions WHERE notified_at IS NULL ORDER BY added_at, source, id`,
 )) as OpportunityAdditionRow[];
 if (!rows.length) return { sent: false, skipped: "no pending additions", total: 0, notified: 0 };
 const sent = await sendTelegram(opportunityAdditionsCard(rows), { fetch: deps.fetch, env });
 if (!sent.sent) return { sent: false, total: rows.length, notified: 0, ...(sent.error ? { error: sent.error } : {}) };
 const pairs = JSON.stringify(rows.map((row) => [row.id, row.source]));
 await store.run(
  `UPDATE opportunity_additions SET notified_at=? WHERE notified_at IS NULL AND EXISTS (
   SELECT 1 FROM json_each(?) p
   WHERE json_extract(p.value,'$[0]')=opportunity_additions.id
     AND json_extract(p.value,'$[1]')=opportunity_additions.source)`,
  new Date().toISOString(), pairs,
 );
 return { sent: true, total: rows.length, notified: rows.length };
}
