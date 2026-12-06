# Funder logo licensing ledger

Checked 2026-12-02. This ledger records why each entry in
`public/brand/funders/sources.json` carries the licence status it carries.

Provenance tags follow the global policy. `VERIFIED` means the page was fetched
in this pass and the quoted sentence appeared on it. `INFERRED` means a checked
page did not answer the question, so the safe default was taken.

## Status values

- `kit`: an official brand kit publishes files and its usage rules permit an
  unaltered mark in a third party directory.
- `permission`: an explicit written grant for this directory. None on file yet.
- `nominative`: unaltered referential use is permitted, with no kit involved.
- `unverified`: no verified grant. In licensed mode the renderer shows a
  generated monogram rather than the local file.

## The rule that follows

`app/funding-brands.ts` defaults to displaying verified-source local files.
With `NEXT_PUBLIC_BRAND_LOGO_MODE=monogram`, only `kit`, `permission` and
`nominative` files may render. Known brands without a permitted file and
catalog entries without a verified mark use deterministic monograms. Nothing
is hotlinked.

## Per entry

| key | name | licence | termsUrl | evidence |
| --- | --- | --- | --- | --- |
| aws | AWS | unverified | https://aws.amazon.com/trademark-guidelines/ | VERIFIED: "Any such use should be in plain text only (no logos)". |
| github | GitHub | nominative | https://brand.github.com/foundations/logo | VERIFIED: "Link to GitHub. Use a permitted GitHub logo to link to GitHub." The directory tile links to github.com. |
| supabase | Supabase | kit | https://supabase.com/brand | VERIFIED: official kit plus "Use the Supabase logos only to refer to Supabase. Do not change the files or the logo colors." |
| google | Google | unverified | https://partnermarketinghub.withgoogle.com/brands/google/overview/ | VERIFIED: brand resources sit behind an application, "Please complete your application to access brand resources." |
| yc | Y Combinator | unverified | https://www.ycombinator.com/legal | VERIFIED: "The Y Combinator name and logos are trademarks of Y Combinator ... Any rights not expressly granted herein are reserved by Y Combinator." |
| nsf | National Science Foundation | unverified | https://www.nsf.gov/policies/brand | VERIFIED: "the NSF logo may only be used with authorized permission from the agency" and the logo is for NSF award recipients acknowledging support. A directory listing is neither. |
| vercel | Vercel | unverified | https://vercel.com/geist/brands | VERIFIED: descriptive use allowed, but "Any advertisements, documentation, websites, or other references that include permitted uses of the Vercel marks must also include the following attribution statement". The directory renders no such statement yet, so no grant is claimed. |
| cloudflare | Cloudflare | unverified | https://www.cloudflare.com/trademark/ | VERIFIED: "Use of Cloudflare trademarks and logos is prohibited, unless expressly authorized under these guidelines or you have first obtained written permission"; word form only is permitted. |
| stripe | Stripe | unverified | https://stripe.com/legal/marks | VERIFIED: marks may be used "to note that you are a Stripe User". A directory listing of a startup program is not that. |
| nvidia | NVIDIA | unverified | https://www.nvidia.com/en-us/about-nvidia/legal-info/logo-brand-usage/ | VERIFIED: "These assets may not be used in any manner that isn't expressly authorized in writing by NVIDIA." |
| openai | OpenAI | unverified | https://openai.com/brand/ | VERIFIED: "Don't: Use the logo without permission or outside OpenAI's terms." |
| microsoft | Microsoft | unverified | https://www.microsoft.com/en-us/legal/intellectualproperty/trademarks | VERIFIED: "Many uses, including our logos, app and product icons, and other designs, will require a license first." |
| posthog | PostHog | unverified | https://posthog.com/handbook/brand/assets | VERIFIED: "you may not use our hedgehog mascot or other illustrative brand assets in any commercial or marketing materials without explicit permission". The stored file is the hedgehog mascot (inspected 2026-12-02). |
| mongodb | MongoDB | unverified | null | VERIFIED 404 at the two trademark standards paths. The brand page defers to "MongoDB Trademark Standards for Use" but that document was not reachable, so no grant is recorded. |
| datadog | Datadog | unverified | null | VERIFIED: press page offers media assets, no logo usage terms were found on it. |
| databricks | Databricks | unverified | null | VERIFIED 404 at `/legal/trademarks`, `/brand` and `/company/brand-guidelines`. |
| techstars | Techstars | unverified | null | VERIFIED 404 at `/brand`, `/legal` and `/press`. |
| ukri | UK Research and Innovation | unverified | null | VERIFIED 404 at `/who-we-are/branding`. |
| kfw | KfW | unverified | null | VERIFIED 404 at the published brand usage paths. |
| ec | European Commission | unverified | null | The EU emblem page returned HTTP 429 in this pass. The rule was not read, so no termsUrl is recorded. |
| sequoia | Sequoia Capital | unverified | null | VERIFIED 404 at `sequoiacap.com/brand/`. No kit or trademark page located. |
| a16z | Andreessen Horowitz | unverified | null | VERIFIED 404 at `a16z.com/brand/`. No kit located. |
| accel | Accel | unverified | null | VERIFIED 404 at `accel.com/brand`. No kit located. The stored file is a letter favicon. |
| nlnet | NLnet | unverified | null | `nlnet.nl/logo/` publishes logo files but states no licence on the page. Files alone are not a grant. |
| sovereign-tech | Sovereign Tech Agency | unverified | null | VERIFIED 404 at `sovereign.tech/brand`. |
| cognition | Cognition | unverified | null | VERIFIED 404 at `/press` and `/brand`. |
| htgf | High-Tech Gründerfonds | unverified | null | Press page carries no logo terms. No kit page located. |
| exist | EXIST | unverified | null | Press page carries no logo terms. No kit page located. |
| climate-kic | Climate KIC | unverified | null | VERIFIED 404 at `climate-kic.org/brand/`. |
| innoenergy | InnoEnergy | unverified | null | VERIFIED 404 at `innoenergy.com/brand/`. |
| fin-capital | Fin Capital | unverified | null | No brand or trademark page located. |
| qed | QED Investors | unverified | null | No brand or trademark page located. |
| ribbit | Ribbit Capital | unverified | null | No brand or trademark page located. |
| hcvc | HCVC | unverified | null | No brand or trademark page located. |
| lowercarbon | Lowercarbon Capital | unverified | null | No brand or trademark page located. |

## Known bad marks that this change retires

- Techstars and Accel: the old dash tile and 32 px letter favicon are no longer
  selected; the current official header wordmarks replace them.
- Google and NVIDIA: wordmarks that were squeezed into square tiles. Both are now
  `unverified`, so both render monograms until a grant arrives.
- PostHog: the local file is the hedgehog mascot, which PostHog excludes from
  commercial use without permission.

## Catalog logo audit — 2026-12-06

The European Innovation Council and Innovate UK use their own official site
header marks, rather than the European Commission favicon and the UKRI parent
mark or generic building. The remaining new registry assets are recognizable
icons published by the funders on their official websites. The exact source
and check date are recorded per entry in `public/brand/funders/sources.json`.
Source verification is not a usage grant; these additions remain `unverified`
and fall back to initials in licensed mode.

### Follow-up on monogram entries

The follow-up checks funder-owned headers, brand pages and recognizable site
icons, and stores the verified artwork locally. A blocked page, a generic or
unreadable favicon, or a mark made for a dark background does not override a
readable monogram. Atomico's terms expressly require prior written consent, so
its mark is not stored.

For mixed-source portals, marks are assigned to individual listing IDs, not the
whole domain. Grants.gov attribution comes from the opportunity's official
owning agency; UK Find a Grant attribution comes from the published funder
field or an official program link. A TED notice does not inherit the portal or
EU mark: the contracting authority may be a different organization.

## Next step

`docs/brand/permission-requests.md` holds one ready to send request per hero
tile. When a grant arrives, set `license` to `permission`, add the written
grant reference, and the same tile upgrades to the official asset with no code
change.
