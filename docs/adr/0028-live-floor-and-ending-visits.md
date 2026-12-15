# ADR-0028: The floor plan is live, and a visit ends when staff end it

- Status: Accepted
- Date: 2026-12-15
- Deciders: project maintainers

## Context

The floor plan answered one question: which table reservations cover a chosen instant. It showed a booked table and a table with guests sitting at it the same way, it said nothing about when a table comes free, and a party seated before its time (or still eating after it) was drawn as a free table. Staff asked for the opposite: see at a glance who is seated where and until when, seat, move and cancel from the table or from the reservation, and press End when a party leaves so the table is available again.

The engine already had the pieces. `seated` and `attended` are reservation statuses, and setting `attended` deactivates the reservation's table allocations, which frees the table in the same transaction (`setStatus` in `apps/api/src/lib/reservations.ts`). What was missing is the read side and a screen built on it.

`GET /v1/venues/{venueId}/floor` is used by the staff app only. It is not part of the public contract (`docs/contract/openapi.yaml`), so this record changes no contract file.

## Decision

1. **Two readings of the floor.** With no `date` and no `time` the route answers the live room: the venue's clock decides the instant. With both it answers a planning snapshot of that instant, as before. The response says which with `live`.
2. **Each table says what it is doing.** A table carries `state` (`free`, `reserved`, `seated`), the party's arrival `time`, the time it is due back `until`, `overdue` when seated guests are past that time, and `next`, the following party on that table the same day. `occupied`, `reservationId`, `guestName` and `partySize` keep their meaning.
3. **In the live room a seated party stays on its table until the visit is ended.** The allocation's time range decides availability and the no-overlap rule, and that does not change. For display only, the live reading also shows a seated party whose allocation does not cover the instant (seated early, or staying late), looking back at most six hours. A snapshot never does this: it shows what is booked.
4. **Ending a visit is the existing `attended` transition.** The staff app calls it End. No new status, column or migration. The engine frees the table in the transaction that records the status, as it already did. An ended visit can be reopened (`attended` to `seated`) if the table is still free.
5. **The staff app keeps one place per reservation.** A panel opened from the reservation's time or name, or from its table, holds Seat, End visit, No-show, Cancel and the table choice. Every action that the engine can reverse shows an Undo in its confirmation; cancelling asks first, because the engine cannot reverse it. (Amended with ADR-0029: after the question the app also waits a few seconds, with Undo, before it sends the cancel.)
6. **The live floor is not a `time` in the address.** A `time` in the address means a planning snapshot that survives a reload and a shared link. Without one, on the venue's current day, the app follows the venue's clock and refetches every 20 seconds.

## Consequences

- One query now reads every active allocation of the day for the venue (plus six hours back), instead of only those covering the instant. It is bounded by a venue's tables times its turns per day.
- Availability and booking are untouched. They still read allocations in one transaction, and the database still enforces no-overlap. A party that overstays is shown, in red, on a table the engine considers free; the next booking on that table is not blocked by the display.
- The design rules hold: status changes and table changes keep their idempotency key and version, and nothing new is stored about the guest. The floor still returns only the guest's name.
- The staff app's floor no longer writes the current time into the address on open, so an old link without `time` opens live instead of pinned to the minute it was first opened.
- "Mark attended" is called "End visit" in the staff app. The status name in the API and the contract stays `attended`.

## Alternatives considered

- **A table status of its own (free, dirty, occupied) stored per table.** It duplicates what the reservation status and the allocations already say, and the two could disagree. Rejected.
- **Extending the allocation when a party overstays.** It would make the display and availability agree, but it changes what the engine promises the next party and needs its own conflict rules. Left for a later decision; the display covers the need to see the overstay.
- **Shortening the allocation when a party is seated early or leaves early.** Ending the visit already frees the table from that moment. Moving the start changes history for no gain.
- **A websocket for the live room.** A 20 second refetch of one small query is enough for a dining room and needs no new infrastructure.
