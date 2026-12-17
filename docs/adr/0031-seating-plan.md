# ADR-0031: A seating plan for one day, worked out by the engine

- Status: Accepted
- Date: 2026-12-16
- Deciders: the owner

## Context

Staff fit an event or a busy night by hand, one reservation at a time, and every change is real the moment it is saved. They need to work on a whole day, overfill it on purpose, see what does not fit and why, and settle it before anything changes. The design is in `docs/superpowers/specs/2026-12-15-seating-plan-design.md`.

`POST /v1/venues/{venueId}/seating-plan` already moved existing reservations between tables atomically. It could not change a time or a stay, add a party or leave one without a table, and it was not in the contract.

## Decision

**The engine calculates and the device keeps the draft.** A new read-only route, `seating-plan/check`, takes the edits of one day and answers with the problems, what would settle each, and, when asked, a table for everyone. The staff app keeps the unfinished plan in the browser. No table is added to the database.

**The apply route grows.** A change may carry a time and a stay, `create` adds parties and `cancel` takes them back, all in one transaction under one idempotency key. The rules of an ordinary booking hold: hours, notice, the limits per guest, the blocklist, the overbooking ceiling, the `enabled` switch for keys (ADR-0030), and the exclusion constraint last.

**The suggestion has fixed aims and no chance in it.** Who gets a table when not everyone fits follows `seatFirst`: the biggest groups by default, or the most guests, or the most parties. After that come the fewest parties moved, the fewest tables joined and the fewest spare seats. A seated or pinned party never moves, and a party with a valid table always keeps one. The search is branch and bound within a fixed number of steps. It counts steps and not time, so the same plan gives the same answer on any machine. `complete` is true only when it has shown that no better answer exists. (Superseded by ADR-0036: an integer program solved exactly by HiGHS, always the proven best, and no `complete`.)

**One way to pick tables.** `lib/table-pick.ts` serves the suggestion, the fixes and every automatic assignment. The rule is the one the engine had (fewest tables, then fewest spare seats), with ties now broken by table name. It replaces a search through every combination, which did not finish in reasonable time when the free tables could not seat the party.

**A guest hears about what they booked.** A change emails the guest only when the date, the time or the party size changed, in a plan and in an ordinary modify. A change of table or of stay emails nobody.

**The assistant edits the same draft, and reads lists.** Its plan tools run in the browser on the person's draft, through the same functions as the buttons, so each is one step to undo. They need no approval, and there is none that applies a plan. A list of parties in a file or a text is read by the model in one call whose only possible answer is a set of rows (`assistant/guest-list`, C86). The rows go to a table the person checks before any of them joins the plan. Requests with a file go only to providers that keep nothing of it.

**Ids of created reservations follow from the request** (venue, idempotency key and `clientId`), so a repeat can name them without storing them. The stored key also records which changes wrote something, so a repeat gets the first answer.

## Consequences

- The app, the assistant and any later client get the same answer to "does this fit".
- The worksheet needs the network for every check. The owner accepted that.
- A draft is guest data at rest in a browser. It is kept small and short: existing parties by id only, removed on apply, discard, sign-out, after 7 days and once the day has passed.
- On a large, overfull day the suggestion is the best found, not a proven best, and says so. (Superseded by ADR-0036.)
- Venues that relied on an email after every change of table no longer get one.
- A shorter stay is offered as a fix only down to half of the party's stay. That figure is a judgement: below it the offer stops being a meal. Staff can still type any stay.

## Alternatives considered

- **Calculate in the browser.** Instant and free of the network, but the table rules would exist twice and the assistant, which runs on the server, could not use them.
- **Store plans on the server.** It would let two people share a plan, at the cost of a new table, retention and erasure rules for draft guest data, and conflicts between editors. The owner ruled out database changes.
- **Stop the search after a time limit.** Rejected: the same plan could then give two answers on two tries.
