# ADR-047 — Suggestion blocks are not core content; a second part for the speed test

Status: accepted (B33, 2026-12-30). Contracts stay 1.15.0: three optional fields, none in K3, no sidecar rebuild needed.

## Context

First runs of B32 on real sites (antiquecandleco.com, wellnessforzebras.com, apexhm.com, 2026-12-30):

- P3-20 opened a must-fix on 82 product pages and P2-01 on 5. What was missing was the "You may also like" block: the theme loads it from `/recommendations/products`, which the site's robots.txt disallows. The product text itself is in the server HTML.
- The AI step left out 6 of 437, 12 of 34 and 4 of 82 pages as "unreadable answer": policies, landing pages, ingredient pages. One value outside a fixed list (page type "policy") threw the whole answer away.
- The speed test left out 8 of 29 pages when its 20 minutes were up.

## Decision

- A suggestion block is found by element name, id or class (`product-recommendations`, `related-products`, `recently-viewed`, …) or by the heading that opens it; never an element holding the `<h1>` or `<main>` (`engine/suggestion-blocks.ts`). Not a platform list: any theme that names its block matches.
- P3-20: when the text differs, the same comparison is made without those blocks. Same → `robotsBlocked.onlySuggestions`, S3 with a reason. Own text missing → S1 as before, and `missing` quotes the own text.
- P2-01 leaves out `js.suggestionWords` (counted only where the check would open). P2-09 still reports the whole word difference.
- AI page reading: an answer that cannot be used is asked for again with the reason. Second time: an unknown page type reads as `other`, a missing topic as the title. An answer cut off at the length limit, or still unreadable, is read in halves (at most quarters). A page with a part left unread is named as a gap and not cached. The reason of every unreadable answer is logged (`handbook.map.unreadable`). Verdicts (K5) get twice the room on the second try.
- Lighthouse in `templates` mode has two units. The second measures what the first had no time for, then the escalations that follow from it; with nothing left it returns at once.

## Alternatives

- Lowering P3-20 for every block that is not the main text by word share: hides real losses. Rejected.
- Raising the unit limit of 20 minutes: too near the 30-minute step limit. Rejected.
- Adding page types to the K14 list: every new word would need a contract change. Held.

## Consequences

- A block whose name and heading are both unknown (another language, generic class) still opens the must-fix.
- A very slow site can take up to 20 minutes more, inside the run cap.
