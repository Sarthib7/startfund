# Pitch run sheet

Event: Accel AI Innovate Berlin, 2 December 2026.
Deck: https://sarthib7.github.io/startfund-pitch/
PDF backup: https://sarthib7.github.io/startfund-pitch/pitch.pdf
Product: https://startfund.ironvale.llc/

The deck is one HTML file. It makes no external requests and works in incognito. Press `N` for speaker notes. The PDF is the fallback if the browser fails.

## Stage setup

1. Open the deck in an incognito window. Press `F` for fullscreen.
2. Open the product in a second tab. Sign in with the demo invite code. Open a saved scan, so the shortlist is on screen before you speak.
3. Keep the invite code on your phone. Do not put it on a slide.
4. Test both tabs on the stage computer before the session. Do not rely on your own laptop.

## Timing

| Time | Slide | What you say |
| --- | --- | --- |
| 0:00 | 1 Cover | "Europe has more money for startups than founders can find. Startfund fixes the search." |
| 0:15 | 2 Problem | The ten portals. One founder. A six-month cycle. |
| 0:50 | 3 Product | Scan, rank, draft. One profile. |
| 1:15 | 4 Demo | Switch tabs. Run the live demo. |
| 2:45 | 5 Model advantage | Open models cut cost 20x. The index carries the accuracy. |
| 3:20 | 6 Technical | Ten parsers, one index, Token Factory on top. |
| 3:50 | 7 Business | Founders pay EUR 9. Funds pay for the map. |
| 4:20 | 8 Traction | 22 on the waitlist, 6 teams, 245 records. |
| 4:35 | 9 Responsible | Source, not promise. |
| 4:47 | 10 Ask | 12 months. 1,000 founders and 50 funds. |

Slide 11 is the sources appendix. Do not present it. Leave it for judges who review the deck after the pitch.

## Demo script

1. Switch to the product tab.
2. Show the saved shortlist. Point at one deadline and one source link.
3. Open the top match. Read the "why it fits" line.
4. Click Draft. Show the email.
5. Switch back to the deck.

Do not create a new profile on stage. Do not type a long company description. Use the saved scan.

## If the demo fails

1. Stay on slide 3. Describe the match card on the slide.
2. Go to slide 5 and finish the argument.
3. Do not debug on stage. Do not open a terminal.
4. If the deck fails, open the PDF backup.

## Criteria coverage

| Criterion | Weight | Where |
| --- | --- | --- |
| Product and user value | 25% | Slides 3, 4, 8, plus the live demo |
| Problem and company potential | 20% | Slides 2, 7, 10 |
| Measurable model advantage | 20% | Slide 5 |
| Technical execution and Token Factory use | 20% | Slide 6 |
| Demo clarity | 10% | Slide 4, plus the live demo |
| Responsible design | 5% | Slide 9 |

## Numbers and sources

- 245 records, 167 open, 10 sources: local catalog snapshot, 26 Nov 2026. VERIFIED by SQL query.
- 22 waitlist signups, 6 beta teams: from your voice note. CONFIRM before the pitch.
- EUR 95.5B: Horizon Europe budget, 2021 to 2027. Public figure.
- 27,000 founders: Atomico State of European Tech 2025. REPORTED.
- 134,000 startups: ESNA 2025. REPORTED.
- Llama 3.3 70B at USD 0.13 per M input and USD 0.40 per M output: Token Factory list price. REPORTED.
- Qwen3-Embedding-8B at USD 0.01 per M tokens, eu-north1: Token Factory list price. REPORTED.
- USD 2.35 per 1,000 scans: INFERRED. Assumes 15k input and 1k output tokens per scan.
- USD 47.50 per 1,000 scans: INFERRED. Same tokens at USD 2.50 input and USD 10 output.

## Q&A prep

1. **Who is the first user?**
   Open-source founders looking for OSS funding, and EU startups at pre-seed or seed. Technical teams of two or three with no finance hire.

2. **Why not Crunchbase, Dealroom or F6S?**
   They index companies or investors. They do not answer "what can I apply to this quarter, and where is the source?" Startfund keeps the deadline and the source on every record.

3. **Why not just ask ChatGPT?**
   A model cannot guarantee a live deadline. It will produce a plausible call that closed last year. We retrieve first, then the model writes. The index decides what is true.

4. **Will founders pay EUR 9?**
   One hour of a grants consultant costs more than a year of Startfund. A missed call costs six months. 22 people joined the waitlist before the product was open.

5. **Why Token Factory and open models?**
   Cost, control and data residency. About 20x cheaper per scan at list price, EU hosting, and a choice of Llama or Qwen. The model layer is not the moat.

6. **What stops a competitor from copying this?**
   The parsers are work, but the durable asset is coverage and freshness. Ten sources with rights notes, conditional fetches and stored provenance. Every contributed program makes the map better.

7. **Two-sided product. Which side first?**
   Founders first. They feel the pain weekly. The fund view uses the same index, so it does not need a second data pipeline.

8. **Would a fund pay for this?**
   Not for deal data. PitchBook and Dealroom own that. Pay for program and application data: who funds what, which programs convert, and who is raising. No incumbent has the application outcomes.

9. **Traction is thin.**
   True. The beta is private. We have 22 on the waitlist and 6 teams testing it. None are paying yet. The stack is live: invite beta, Stripe billing, agent drafts. MCP is next.

10. **What is the ask?**
   A Start Fund check for 12 months. One engineer, US source coverage, and a security review. Targets: 1,000 paying founders, 50 fund seats, 3,000 records.

11. **How do you keep contributed data clean?**
   Suggestions go to a review queue. A reviewer checks the source before approval. Only approved records enter the catalog.

12. **What is live today and what is next?**
    Live: the catalog, the ranked shortlist, source links, drafts, billing. Next: MCP, the application agent and the fund view. The deck labels the fund seat and MCP as next.

## Open items

- Confirm the 22 waitlist and 6 beta team numbers.
- Confirm the contact email on slide 10.
- Wire Token Factory or soften slides 5 and 6 before the pitch. See `docs/token-factory.md`.
- Regenerate the PDF after any slide edit.
