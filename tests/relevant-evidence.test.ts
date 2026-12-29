import assert from "node:assert/strict";
import test from "node:test";
import { profileSchema, relevantEvidence } from "../lib/domain";
import type { Fact } from "../lib/facts";

const climate = profileSchema.parse({
 name: "Green Pre-seed DE",
 description: "Machine learning and modelling for industrial decarbonization and climate software.",
 sector: "Climate tech",
 stage: "Pre-seed",
 companyCountry: "DE",
 needs: ["Grant", "Accelerator"],
});

const usClimate = profileSchema.parse({
 ...climate,
 name: "US Climate",
 companyCountry: "US",
 description: "Climate software for industrial heat pumps and decarbonization.",
});

const fact = (id: string, title: string, source = "NSF Awards"): Fact => ({
 id,
 entityId: "nsf-sbir",
 entity: "NSF SBIR / STTR",
 entityType: "Program",
 title,
 kind: "Award",
 source,
 url: `https://www.nsf.gov/awardsearch/showAward?AWD_ID=${id}`,
 amount: 250_000,
 currency: "USD",
 observed: "2026-01-01",
 fetchedAt: "2026-12-01T00:00:00Z",
 rights: "test",
});

test("German climate profiles do not get NSF SBIR awards as related past funding", () => {
 const facts = [
  fact("1", "SBIR Phase I: AI for prostate MRI clinical decision support"),
  fact("2", "STTR: Neuro-linguistic modelling for clinical decision support"),
  fact("3", "SBIR: Industrial heat pump controls for decarbonization"),
 ];
 assert.deepEqual(relevantEvidence(facts, climate).map((row) => row.id), []);
});

test("US climate profiles keep topical NSF awards and drop weak biomedical token matches", () => {
 const facts = [
  fact("mri", "SBIR Phase I: AI for prostate MRI clinical decision support"),
  fact("nlp", "STTR: Neuro-linguistic modelling for clinical decision support"),
  fact("heat", "SBIR: Industrial heat pump controls for climate decarbonization"),
  fact("cordis", "Industrial heat pump controls for climate decarbonization", "CORDIS"),
 ];
 assert.deepEqual(
  relevantEvidence(facts, usClimate).map((row) => row.id),
  ["heat", "cordis"],
 );
});
