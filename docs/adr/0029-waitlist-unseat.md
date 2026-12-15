# ADR-0029: A seat from the waitlist can be taken back

- Status: Proposed
- Date: 2026-12-15
- Deciders: project maintainers

## Context

Seating a party from the waitlist is one tap on a busy screen, and a tap on the wrong row is normal mid-service. Until now it could not be taken back. `waitlist.seat` creates a seated walk-in and marks the entry `seated` (C59), and no write moves an entry out of `seated`. Staff who seated the wrong party had to cancel the walk-in and add the party to the waitlist again. That loses the party's place in a first-come queue, because a new entry has a new `createdAt`, and for an entry from the public join (ADR-0021) it loses the guest's entry and leave link.

The staff app now offers Undo after every change a person makes. Changes the engine can reverse (a status, a table move, an edit) are undone with the write that already exists. A cancel cannot be reversed, so the app waits a few seconds before it sends one. A seat cannot wait: the host walks the party to the table, so "no table free" has to be the answer to the tap, not a message a few seconds later. So the seat needs an inverse in the engine.

## Decision

We add `POST /v1/venues/{venueId}/waitlist/{entryId}/unseat` (`waitlist.unseat`, conformance case C80).

In one transaction, under the idempotency key's lock and the entry's row lock, it cancels the walk-in reservation the seat created and sets the entry back to `waiting`. The entry keeps its `createdAt`, so it returns to its place in the queue, and its leave link, so a guest who joined online reads `waiting` again.

It is allowed only while the entry is `seated` and its walk-in is still `seated`. A visit that ended, a walk-in that staff cancelled or moved to another status, and an entry that already waits or was removed fail with `invalid_transition` and change nothing.

The cancel is the reservation's own write and goes through `cancelReservation`: the next version, the freed table allocations, the tombstone and the `cancelled` event. It carries the request's idempotency key, stored as that cancel's key, as a seat's key is stored as the walk-in's create key. The entry keeps `reservationId` after the unseat, so a repeat of the key is recognised as this entry's unseat; the next seat overwrites it.

The route sends no email. The guest is still waiting, so a cancellation notice would be wrong.

The route takes the `write` role like the seat. No MCP tool is added: an agent that seats a party does so on a person's word, and the staff app is where a mis-tap happens.

## Consequences

- A wrong seat costs one tap to fix and the queue stays fair. The staff app and the in-app assistant use it for Undo.
- The waitlist's status machine gains one move, `seated` to `waiting`. Every other move is unchanged, and the public leave (C75) and the dated-entry rule (C77) apply to the entry as before once it waits again.
- A `waiting` entry can now have a `reservationId`, naming a cancelled walk-in. The contract says so. Nothing in the engine reads it for a waiting entry except the replay check.
- A repeat of the seat's key after an unseat returns the walk-in it made, now `cancelled`. This is the rule of every create: a repeat of the key names the first result.
- A repeat of an unseat's key after the entry was seated again fails with `invalid_request`, because the entry then names another walk-in. A retry arrives within seconds, long before a host seats the same party twice, so we accept it.
- The undone walk-in stays in the data as a cancelled reservation with its events. Cover counts ignore cancelled reservations, so it does not count as a visit.
- No schema change and no new error code.

## The rest of Undo in the staff app

This ADR is also the record of how the staff app undoes the other changes, none of which touches the engine or the contract:

- **Changes the engine can reverse** act at once, and the confirmation offers Undo: a status (the reverse transition), a table move or a first table (the previous tables, or none), an edit (the previous values), a new booking or walk-in (a cancel), a saved seating plan (the plan that puts every party back, at the versions the save produced), a party added to the waitlist (its removal), a deleted table, service or floor item (created again with the same values).
- **Changes the engine cannot reverse** (cancelling a reservation, removing a party from the waitlist) are held in the browser for six seconds with Undo, then sent. Leaving or hiding the page sends them at once with `keepalive`, and so does any other change to the same record. The request, when it leaves, is the ordinary write with its own idempotency key; if the server refuses it, the screen puts the record back and says so. Another device does not see the change during those seconds.
- **The assistant** follows the same rule: an approved cancellation is held for the same window before its approval reaches the server.
- **No Undo on purpose:** revoking an API key, removing a team member, revoking an invitation, rotating the booking key and transferring ownership. Each closes an access, and reopening it by a tap on a toast would be the wrong default; each asks before it acts.

## Alternatives considered

- **Cancel the walk-in and add a new entry.** No engine change, but the party goes to the back of the queue and a public entry loses its link. This is the manual workaround the decision replaces.
- **Delay the seat in the app, like a cancel.** It gives Undo with no engine change, but a refused seat (`slot_taken`, no table free) would reach the host seconds after the tap, and other devices would not see the table taken in the meantime.
- **Delete the walk-in instead of cancelling it.** A reservation is never deleted outside erasure and retention, and other clients may already have received its `created` event. A cancel is the write they understand.
- **A key of its own kind for the unseat, with the cancel written under no key.** The reservation's trace finds each event's key by reservation, kind and version (C65). The cancel would then show no key, against the rule that every reservation write carries one.
