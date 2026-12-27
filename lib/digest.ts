import type { Profile, Radar } from "./domain";
import { emailTemplate, escapeHtml as esc } from "./email-template";

export function digestHtml(profile: Profile, digest: Radar, unsubscribe?:string, origin?:string) {
  const bodyHtml = digest.matches.length
    ? `<ol>${digest.matches.slice(0,5).map(m=>`<li style="margin-bottom:18px"><a href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">${esc(m.title)}</a><br>${esc(m.kind)} · ${m.score}% fit · ${m.deadline ? "Due "+esc(m.deadline) : "No listed deadline"}<br>${esc(m.reason)}</li>`).join("")}</ol>`
    : "<p>No matching listings in this scan.</p>";
  const { html } = emailTemplate({
    origin,
    preheader: digest.matches.length ? `${digest.matches.length} match${digest.matches.length===1?"":"es"} in this week's scan.` : "No matching listings in this week's scan.",
    title: profile.name,
    paragraphs: [`Scan: ${digest.scannedAt.slice(0,10)} UTC`],
    bodyHtml,
    footer: unsubscribe ? `<a href="${esc(unsubscribe)}">Unsubscribe</a>` : undefined,
  });
  return html;
}
