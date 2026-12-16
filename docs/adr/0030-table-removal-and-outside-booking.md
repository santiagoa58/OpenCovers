# ADR-0030: A table in use is not removed, and the venue switch gates bookings by API key

- Status: Proposed
- Date: 2026-12-16
- Deciders: project maintainers

## Context

Two rules of the engine existed in the data model and in the staff app but not in the engine. A review read both in code. Tests written for this ADR confirmed them before anything changed.

### Removing a table

`DELETE /v1/venues/{venueId}/tables/{tableId}` deleted the table row and nothing else. `table_allocations` names a table by id with no foreign key, so the allocations of every reservation on the table stayed, pointing at a table the venue no longer had. Measured against the engine as it was (the first run of `apps/api/test/table-removal.test.ts`, 15 of 19 tests failing):

- The removal of a table with an upcoming reservation, or with a party seated at it, answered `200`.
- The reservation stayed `booked` or `seated` and kept the table's id. No read failed. The floor left the party out, because the floor is built from the venue's tables. The agenda and the reservation still named the removed id. Availability forgot the table, so the venue's capacity fell while the reservation still counted in pacing.
- The reservation could then be seated, and a no-show on it could be put back to `booked`, on a table that did not exist.
- A booking made at the same moment as the removal could commit on the table after it was gone.

For a restaurant this is a party that arrives and has no table on any screen. The staff app offers Undo right after a removal, which puts the table back with its id, but only for a few seconds and only on the device that removed it.

### The venue switch

A venue has `enabled`, off by default, and the requirement REQ-N1 calls it turning the engine on: it needs a notice address (C6). The staff app shows it in Settings as "Let outside apps book". The contract said what the switch needs and never what it does. In the engine it was written by `venue.setConfig` and read back, and no booking path looked at it. `apps/api/test/venue-enabled.test.ts` confirmed it: with the switch off, a `write` key created reservations, walk-ins and waitlist seats (6 of its 10 tests fail without the rule below). So the switch promised staff a control they did not have.

## Decision

### A table that reservations hold is not removed

1. The removal is refused while a reservation holds the table. A reservation holds a table while it is `booked` or `seated` and its time at the table ends today or later by the venue's clock. The refusal is `table_in_use` (409), and it changes nothing.
2. The error says what staff need to fix it: `details` is `{"reservations": n, "nextDate": "YYYY-MM-DD"}`, and `message` says the same in a sentence. This is the first error with `details`. The field is optional on the error shape and absent on every other code.
3. Finished reservations do not block: `attended`, `no_show` and `cancelled` ones, and `booked` or `seated` ones whose table time ended before today. They keep the table's id after the removal, so history still reads, and a table added again with that id is the table they name.
4. The check and the removal are one transaction, serialized with every write that gives a reservation a table. The removal takes the venue's planner lock, which every automatic assignment already holds, and locks the table row for update. Every write that names tables reads those rows `FOR SHARE` inside its own transaction, at the point where it checks they belong to the venue. So a removal waits for a write that is still running and then counts it, and a write that starts after a removal no longer finds the table and fails with `invalid_request`, the code C3 already gives an unknown table.
5. A table that does not exist counts as no table. A reservation that still names one cannot be seated, put back to `booked` or `seated`, moved in time or grown: it fails with `table_required`, the code that already tells staff to assign a table. A modify that names tables the venue has clears it. Reads, notes, ending the visit and cancelling work as before.
6. No migration rewrites data. A database that already holds such reservations keeps them as they are, and rule 5 makes them safe: they read, they cannot go further on the missing table, and a modify fixes them.
7. An unknown table id still answers `200` and changes nothing, so a repeated removal is harmless.

The table routes were not in `openapi.yaml`. This ADR adds them as they are, with the new refusal.

### The venue switch gates new reservations made with an API key

1. While `enabled` is off, a request made with an API key cannot add a reservation: `reservation.create`, the walk-in and `waitlist.seat` fail with `venue_not_enabled` (403). The MCP server uses a key, so it is covered. The role of the key does not matter.
2. A staff session is never refused by it. The venue's own booking page is never refused by it either: that page has its own switch, online booking (C39), and its own key.
3. The switch stops new reservations and nothing else. With it off a key still reads, and still modifies, changes the status of and cancels the reservations the venue has, and adds a party to the waitlist. A venue that turns the switch off must not lock a partner out of cancelling a booking it made.
4. The refusal comes before every other check of a well-formed request, and it writes nothing, the idempotency key included. The switch is read with the venue's other booking rules at the start of the create and applied inside its transaction, after the key lookup. So a repeat of a create that succeeded returns that reservation whatever the switch says now, and a create already running when an admin turns the switch off can still commit, as with any other change of the rules.
5. The code is its own, not `forbidden`: `forbidden` means the key's role is too low, and an agent that reads it asks for a stronger key. `venue_not_enabled` tells it to ask the restaurant to turn the switch on.

## Consequences

- Staff can no longer strand a party by removing its table. They move or cancel the reservations first, and the refusal tells them how many and from when. Removing a table that only has history stays one tap, with Undo.
- A venue that reshapes its room with bookings ahead has more steps: each held table needs its reservations moved first. The seating plan route moves many at once.
- The lock order is the planner lock, then table rows. A write that names tables takes a shared row lock it did not take before. Shared locks do not block each other, so two bookings that name the same table still meet only at the exclusion constraint, as before. A removal waits for the writes of its venue that are in flight, a few milliseconds each.
- A `no_show` left on a missing table cannot be put back to `booked`, and a `no_show` cannot be modified, so no write gives it another table. Putting the table back with its id (Undo, or adding it again) is the way out. Only data older than this ADR can be in that state.
- **The switch now does what its label says, and that changes behaviour for existing installs.** `enabled` is off by default, so a venue that never turned it on and books through an API key or the MCP server stops accepting those creates until an admin turns it on in Settings, which needs a notice address. Nothing in the data is changed by the upgrade. Release notes must say this. The tests of other cases that book with a key now seed their venue switched on.
- An `admin` key can turn the switch on through `venue.setConfig`, as it can change every other setting. A venue that wants the switch to bind an integration gives it a `write` key.
- A venue has two switches for two audiences: `enabled` for keys, and online booking for its own page. The staff app words them apart.

## Alternatives considered

- **A foreign key from `table_allocations` to `tables`.** It would make the database refuse the removal, which is the house rule for overlap. Rejected for now: finished and past reservations must keep naming a removed table, so the key would need history rows moved or tables soft-deleted, and databases that already hold stranded rows would fail the migration. The transaction with row locks gives the same guarantee for the reservations that matter without a migration. A soft delete with a foreign key is the stricter design if this proves too weak.
- **Remove the table and free its reservations.** The engine could drop the allocations and leave the reservations without tables for staff to place. Rejected: it turns one tap into several parties with no table, found later, and it writes to reservations as a side effect of a settings change, with versions and events nobody asked for.
- **Refuse only upcoming reservations, not today's earlier ones.** "Ends today or later" keeps the table while a lunch that already ended is still `seated` on screen. That is deliberate: staff end the visit first, and the floor never shows a party on a table that is gone.
- **Let the switch gate every write and read by a key.** Simpler to state. Rejected because turning it off would stop a partner from cancelling or reading its own bookings, which helps no guest.
- **Gate the public booking page with it too.** Rejected: the page has its own switch with its own conditions (C39), and one control with two meanings is how the flag came to mean nothing.
- **Leave the flag unenforced and remove the control.** Rejected: restaurants need a way to stop outside bookings without revoking every key, and the notice-address rule of REQ-N1 only makes sense if being on means something.
