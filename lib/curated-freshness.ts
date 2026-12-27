// Pure freshness check for hand-checked catalog data. Callers pass rows in, so this module has
// no local imports and cannot form a cycle with programs.ts or government-programs.ts.
// Dates without a time are UTC days. An entry is fresh through exactly maxAgeDays (default 90).

export type CuratedFreshnessKind =
  | "curated-program"
  | "government-program"
  | "accelerator"
  | "program-offer"
  | "published-figure";

export type CuratedStaleReason = "stale" | "missing-date" | "invalid-date";

export type CuratedFreshnessEntry = {
  id: string;
  kind: CuratedFreshnessKind;
  source: string;
  checkedAt: string | null;
  ageDays: number | null;
  stale: boolean;
  reason: CuratedStaleReason;
};

export type CuratedFreshnessRow = {
  id: string;
  verifiedAt?: string | null;
  source?: string;
  url?: string;
};

export type CuratedFreshnessOffer = {
  checked?: string | null;
  url?: string;
};

export type CuratedFreshnessFigure = {
  funderId: string;
  checked?: string | null;
  url?: string;
};

export type CuratedFreshnessInputs = {
  curatedPrograms?: readonly CuratedFreshnessRow[];
  governmentPrograms?: readonly CuratedFreshnessRow[];
  accelerators?: readonly CuratedFreshnessRow[];
  programOffers?: Readonly<Record<string, readonly CuratedFreshnessOffer[]>>;
  publishedFigures?: readonly CuratedFreshnessFigure[];
};

const DAY_MS = 86_400_000;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseUtc(value: string): number | null {
  const text = value.trim();
  if (!text) return null;
  const parts = DATE_ONLY.exec(text);
  if (parts) {
    const year = Number(parts[1]);
    const month = Number(parts[2]);
    const day = Number(parts[3]);
    const ms = Date.UTC(year, month - 1, day);
    const date = new Date(ms);
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      return null;
    }
    return ms;
  }
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? ms : null;
}

function parseAsOf(asOf: string | Date): number {
  const ms = typeof asOf === "string" ? parseUtc(asOf) : asOf instanceof Date ? asOf.getTime() : NaN;
  if (ms === null || !Number.isFinite(ms)) throw new RangeError(`Invalid as-of date: ${String(asOf)}`);
  return ms;
}

type Classification =
  | { checkedAt: string | null; ageDays: number | null; stale: true; reason: CuratedStaleReason }
  | { checkedAt: string; ageDays: number; stale: false; reason: null };

function classify(checkedAt: string | null | undefined, asOfMs: number, maxAgeDays: number): Classification {
  const raw = typeof checkedAt === "string" ? checkedAt.trim() : "";
  if (!raw) return { checkedAt: null, ageDays: null, stale: true, reason: "missing-date" };
  const checkedMs = parseUtc(raw);
  if (checkedMs === null) return { checkedAt: raw, ageDays: null, stale: true, reason: "invalid-date" };
  const ageDays = Math.floor((asOfMs - checkedMs) / DAY_MS);
  if (ageDays > maxAgeDays) return { checkedAt: raw, ageDays, stale: true, reason: "stale" };
  return { checkedAt: raw, ageDays, stale: false, reason: null };
}

export function staleCurated(
  asOf: string | Date,
  maxAgeDays = 90,
  inputs: CuratedFreshnessInputs = {},
): CuratedFreshnessEntry[] {
  if (!Number.isFinite(maxAgeDays) || maxAgeDays < 0) {
    throw new RangeError(`Invalid max age in days: ${String(maxAgeDays)}`);
  }
  const asOfMs = parseAsOf(asOf);
  const stale: CuratedFreshnessEntry[] = [];
  const add = (id: string, kind: CuratedFreshnessKind, source: string, checkedAt: string | null | undefined) => {
    const result = classify(checkedAt, asOfMs, maxAgeDays);
    if (result.stale) stale.push({ id, kind, source, ...result });
  };
  const addRows = (rows: readonly CuratedFreshnessRow[] = [], kind: CuratedFreshnessKind, fallback: string) => {
    for (const row of rows) add(row.id, kind, row.url ?? row.source ?? fallback, row.verifiedAt);
  };

  addRows(inputs.curatedPrograms, "curated-program", "Official program links");
  addRows(inputs.governmentPrograms, "government-program", "Government program links");
  addRows(inputs.accelerators, "accelerator", "Accelerator directory");
  for (const [programId, offers] of Object.entries(inputs.programOffers ?? {})) {
    offers.forEach((offer, index) => add(`${programId}#${index + 1}`, "program-offer", offer.url ?? "program-offers", offer.checked));
  }
  (inputs.publishedFigures ?? []).forEach((figure, index) => {
    add(`${figure.funderId}#${index + 1}`, "published-figure", figure.url ?? "published-figures", figure.checked);
  });
  return stale;
}
