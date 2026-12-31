# "More from the same shelf": how the four items are chosen

Second invoice label (`/admin/ship/invoices`, "2nd page"). Built Dec 31, 2026. Before this the items came from one store category, nearest in price; when a sold item's category was unknown, from the whole store by price alone.

## 1. Rules (every package, when the page opens, no AI)
`lib/shop/shelf-match-core.ts`. Each title is read into clues; pieces that share clues score, and rare clues score more.

| Clue | Example | Note |
|---|---|---|
| Place | Ohio, "PA", an Ohio shelf | the heaviest single clue; a piece from another state is held back |
| Word | Susquehanna, Keepsake | counts for more when it keeps to one shelf, place or field; "house" and "John" count for little |
| Phrase | West Point | two telling words together |
| Field | railroad, scouting, hymns | told by any of several words (`THEMES`) |
| Kind | postcard, LP, DVD | doubled for things bought as that thing: DVDs, CDs, LPs, patterns, trading cards |
| Shelf | Fiesta / Homer Laughlin | one clue among the others |

Smaller pushes: price from half to double what they paid; listed in the last 30 days; same haul, only when the piece already matches.
Buyer evidence raises clues the order already has: several items sharing a clue; earlier purchases; living in the state the item is about. An address alone never adds anything.
A shelf Todd sets limits the list to that shelf; a search he sets leads it. Pieces must be live on the marketplace the buyer used. Four near-copies are avoided.

## 2. AI (one package at a time, after the page opens)
`lib/shop/shelf-match-ai.ts`, `matchWithAi`. Gateway alias `fia-cheap`.
1. Read: what does this buyer likely collect, and which phrases would find more? Shown 20 of Todd's own shelf and search choices.
2. Gather about 40 real pieces: rules with those phrases, rules without, and nearest in meaning (the site search's vectors).
3. Choose four by number, so it can't name something that isn't in stock. Shown Todd's last 10 hand-picked sets.

Sent: titles, prices, shelves, earlier titles, two-letter state. No names, usernames or addresses.
Saved in `invoice_matches` (migration 0084), so a package is asked about once unless its items, shelf or search change. If the AI fails or is off, the rules' list stays.

## 3. Learning
Hand-picked items are saved beside what was offered (`shown`, `chosen`) and go into step 3's examples.

## Measured on past packages (rules only, Dec 31, 2026)
93 marketplace packages where Todd had set the shelf or search himself. Share of the four items that fit his choice: 17% before, 67% first version, 72% after fixes made while looking at these same packages. The old figure is low partly because these are the packages he felt needed correcting. By top score: 7-13, 64%; 14-20, 71%; 21-27, 74%; 28+, about 79%. `SURE` = 14; about a quarter of past packages fall below it.
For 79 of the 93 the rules' best 30 held at least four right pieces, so the AI usually has good ones to choose from. The AI pass itself has not been measured.
