import sources from "../public/brand/funders/sources.json";

// Assets are copied from the icon declarations on each organization's official
// website. sources.json retains the original URLs for review and future updates,
// plus the licence status that decides whether a local file may render at all.
export const fundingBrands = sources;
export type FundingBrand = (typeof sources)[keyof typeof sources];

// Rung 1 of the logo ladder: licence values that permit the official local file.
// "kit" is a published brand kit whose terms allow referential use, "permission"
// is an explicit grant for this directory, "nominative" is unaltered referential
// use. "unverified" has no verified grant. The owner asked for the real marks,
// so the default renders every stored official file and the licensed set is one
// flag away: NEXT_PUBLIC_BRAND_LOGO_MODE=monogram. docs/brand lists which brands
// have no grant, and that list is the risk record.
const displayable = new Set(["kit", "permission", "nominative"]);
export type LogoMode = "all" | "licensed";
const defaultMode = (): LogoMode => process.env.NEXT_PUBLIC_BRAND_LOGO_MODE === "monogram" ? "licensed" : "all";
const canRender = (brand: FundingBrand, mode: LogoMode) => Boolean(brand.src) && (mode === "all" || displayable.has(brand.license));

// Longest domain wins, so a subdomain entry such as devin.ai is not swallowed by
// a shorter parent domain. Matching stays pure: no network or DNS is consulted.
const domainIndex = Object.values(fundingBrands)
 .flatMap(brand => brand.domains.map(domain => ({domain, brand})))
 .sort((left, right) => right.domain.length - left.domain.length);

function matchOfficialUrl(url: string): FundingBrand | undefined {
 try {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return undefined;
  const page = parsed.origin + parsed.pathname;
  const byPage = Object.values(fundingBrands).find(brand => "pages" in brand && brand.pages.includes(page));
  if (byPage) return byPage;
  const host = parsed.hostname.toLowerCase();
  return domainIndex.find(({domain}) => host === domain || host.endsWith("." + domain))?.brand;
 } catch { return undefined; }
}

export function fundingBrand({id, url}: {id?: string; url?: string}): FundingBrand | undefined {
 if (url) {
  const byUrl = matchOfficialUrl(url);
  if (byUrl) return byUrl;
 }
 const identity = id?.replace(/^funder-/, "");
 if (!identity) return undefined;
 return Object.values(fundingBrands).find(brand => brand.ids.some(value => value === identity));
}

// The monogram is a pure function of the name. FNV-1a gives a stable hue, so the
// server and the client paint the same tile. No Date, Math.random or DOM reads.
export function monogramHue(name: string): number {
 let hash = 2166136261;
 for (const character of name) hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619) >>> 0;
 return hash % 360;
}

export function monogramInitials(name: string): string {
 const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
 const picked = words.length > 1 ? words.slice(0, 2).map(word => [...word][0]) : [...(words[0] ?? "")].slice(0, 2);
 return picked.join("").toUpperCase() || "?";
}

export function monogramTile(name: string): {initials: string; hue: number} {
 return {initials: monogramInitials(name), hue: monogramHue(name)};
}

// The ladder itself, kept as data so tests can assert it without a DOM.
// A wordmark gets a 2:1 tile so it is never squeezed into a square.
export type FundingLogoView =
 | {kind: "asset"; src: string; width: number; height: number; scale: number; label: string}
 | {kind: "monogram"; initials: string; hue: number; label: string}
 | {kind: "neutral"; label: string};

export function brandLogoView(brand: FundingBrand, size: number, mode: LogoMode = defaultMode()): FundingLogoView {
 // The stored file is the official form the organization publishes: colour where
 // published, monochrome where that is the only form. It is never recoloured,
 // cropped or otherwise altered here.
 if (canRender(brand, mode)) {
  return {kind: "asset", src: brand.src, width: size * (brand.variant === "wordmark" ? 2 : 1), height: size, scale: brand.opticalScale, label: brand.name};
 }
 return {kind: "monogram", ...monogramTile(brand.name), label: brand.name};
}

export function fundingLogoView({id, url, name}: {id?: string; url?: string; name?: string}, size = 40): FundingLogoView {
 const brand = fundingBrand({id, url});
 if (brand) return brandLogoView(brand, size);
 if (name?.trim()) return {kind: "monogram", ...monogramTile(name), label: name};
 return {kind: "neutral", label: "Funding source"};
}
