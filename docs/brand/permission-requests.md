# Permission requests for the 12 hero tiles

The landing page shows 12 organizations in one grid. Each tile currently renders
a generated monogram. These requests ask for the approved logo file so the tile
can upgrade to the official asset.

Rules for every request:

- Send one message per organization. Do not mass mail.
- Send from an address on the Startfund company domain.
- Link the live directory page so the reviewer sees the exact use.
- State that the mark stays unaltered, and that the directory is independent.
- Offer removal on request. Keep the reply on file and record it in
  `docs/brand/licensing.md` as `permission`.
- Do not invent a contact address. Use the brand or legal contact linked from the
  terms page listed per organization, except where a verified address is quoted
  below.

Shared text for all 12:

> We run Startfund, a source backed funding directory sold as a paid product. It
> lists public funding programs, grants, accelerators, and startup credit
> programs. We would like to show your program logo on one tile in that
> directory, beside the program name, linking to your official program page.
> The mark will stay unaltered. We will not recolour it, crop it, animate it, or
> place it on merchandise. The directory states that it is independent and that
> no partnership or endorsement is implied. We will remove the mark on request.
> Please confirm the approved file and any usage conditions.

## 1. Sequoia Capital

- Terms page: none located. No kit was found in this pass.
- Current local file: `public/brand/funders/sequoia.png`, copied from
  `https://framerusercontent.com/images/BjlCZkZ0WlX5JcURORpeyljjCmM.png`.
- Ask for: the approved company or program mark, plus the conditions of use.
- Caveat: state that no published kit was found, so an explicit written answer
  is the only basis for display.

## 2. Andreessen Horowitz (a16z)

- Terms page: none located. No kit was found in this pass.
- Current local file: `public/brand/funders/a16z.png`, copied from
  `https://d1lamhf6l6yk6d.cloudfront.net/uploads/2025/06/Favicon-%E2%80%94-180x180px.png`.
- Ask for: the approved wordmark or program mark for the a16z speedrun and
  fintech programs, since one tile covers all three program ids.
- Caveat: the stored favicon is not the wordmark. Ask which file is current.

## 3. Accel

- Terms page: none located. No kit was found in this pass.
- Current local file: `public/brand/funders/accel.png`, copied from
  `https://www.accel.com/icon.png?icon.399ir6exptelf.png`.
- Ask for: the approved wordmark.
- Caveat: the stored file is a 32 px letter favicon, not the wordmark.

## 4. Y Combinator

- Terms page: https://www.ycombinator.com/legal
- Current local file: `public/brand/funders/yc.png`, copied from
  `https://bookface-static.ycombinator.com/assets/ycdc/favicon-c8a914eeeba9fe6f7a863b35608b55aeedd7c1ff409c97b9ecb96b7a6c278d70.ico`.
- Ask for: prior written permission for the YC mark, as the legal page reserves
  rights that it does not expressly grant.
- Caveat: quote their sentence back and ask them to confirm the tile use in one
  reply.

## 5. Techstars

- Terms page: none located.
- Current local file: `public/brand/funders/techstars.png`, copied from
  `https://cdn.bfldr.com/T71J6AJ4/at/q86ewb-df6l8w-98fkd7/TS_favcon.png?format=png`.
- Ask for: the current underscore wordmark plus the brand kit link.
- Caveat: the stored file renders a dash, not the current underscore wordmark.

## 6. NLnet

- Terms page: none. `https://nlnet.nl/logo/` publishes files but states no
  licence.
- Current local file: `public/brand/funders/nlnet.png`, copied from
  `https://nlnet.nl/favicon.ico`.
- Ask for: the approved logo file and a short statement of permitted use.
- Caveat: file download is not a licence. Ask for the statement in writing.

## 7. Sovereign Tech Agency

- Terms page: none located.
- Current local file: `public/brand/funders/sovereign-tech.png`, copied from
  `https://www.sovereign.tech/static/images/favicons/apple-touch-icon.png`.
- Ask for: the approved mark and the conditions of use.
- Caveat: state that no published kit was found.

## 8. National Science Foundation

- Terms page: https://www.nsf.gov/policies/brand
- Current local file: `public/brand/funders/nsf.png`, copied from
  `https://www.nsf.gov/themes/custom/nsf_theme/favicons/android-icon-192x192.png`.
- Ask for: written authorisation for the logo, or plain text only if the agency
  prefers.
- Caveat: their policy limits logo use to award recipients acknowledging
  support. The directory is not an award recipient. Ask which option they allow,
  and accept plain text if that is the answer.

## 9. Vercel

- Terms page: https://vercel.com/geist/brands. Verified contact on that page:
  brand@vercel.com
- Current local file: `public/brand/funders/vercel.png`, copied from
  `https://assets.vercel.com/image/upload/q_auto/front/favicon/vercel/apple-touch-icon-180x180.png`.
- Ask for: confirmation that the descriptive tile use is covered, and the exact
  attribution statement they want rendered with it.
- Caveat: their guidelines allow descriptive use but require an attribution
  statement. Say that we will render the statement they specify.

## 10. GitHub

- Terms page: https://brand.github.com/foundations/logo
- Current local file: `public/brand/funders/github.png`, copied from
  `https://github.githubassets.com/favicons/favicon.png`.
- Ask for: confirmation for the GitHub for Startups tile, and the current
  Invertocat file from the brand toolkit.
- Caveat: their page already permits an unmodified logo that links to GitHub.
  Keep that link on the tile, and ask whether the program tile needs more.

## 11. AWS

- Terms page: https://aws.amazon.com/trademark-guidelines/
- Current local file: `public/brand/funders/aws.png`, copied from
  `https://a0.awsstatic.com/libra-css/images/site/touch-icon-ipad-144-smile.png`.
- Ask for: written permission for the AWS Activate tile, or confirmation that
  plain text only applies to the directory.
- Caveat: their fair use section says plain text only, no logos. Until they
  reply, the tile stays a monogram and the program name stays as text.

## 12. Cognition

- Terms page: none located.
- Current local file: `public/brand/funders/cognition.png`, copied from
  `https://cognition.ai/apple-icon.png?apple-icon.3ldv32hvdcixr.png`.
- Ask for: the approved Devin and Cognition mark plus conditions of use.
- Caveat: one tile covers the `devin` and `devin-startups` ids. Ask which mark
  represents both.

## After a reply arrives

- Store the written grant with the project records.
- Set `license` to `permission` in `public/brand/funders/sources.json`, set
  `termsUrl` to the grant page if one exists, and update `checkedAt`.
- If the grant names a specific file, copy that file into
  `public/brand/funders/` and point `src` at it. Never hotlink.
- If the answer is no, set `license` to `unverified`, keep `termsUrl` as
  evidence, and leave the monogram tile in place.
