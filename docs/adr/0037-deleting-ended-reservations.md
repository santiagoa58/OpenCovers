# ADR-0037: Deleting cancelled and no-show reservations

- Status: Proposed
- Date: 2026-12-17
- Deciders: project maintainers

## Context

An owner planned a night, saved it by accident and had the assistant undo it. The assistant cancelled the bookings, so the Agenda showed "26 cancelled or no-shows" for the day. The owner was going to enter the bookings again and did not want 26 records that looked like mistakes. Nothing could remove a reservation: the engine cancels, marks no-shows and erases guest data, and erasure keeps the reservation's date, party size and status so cover counts survive (C5). The assistant answered that the app has no way to do it.

What a delete has to settle, read in the code as it is:

- **Who may.** Erasure is the one irreversible removal the contract has. ADR-0019 made it admin only (`adminOnly`, a key or a session with `admin`), because a leaked `write` key must not be able to destroy a venue's records. It takes an `admin` key as well as a session.
- **The design rules.** Every write carries an idempotency key and produces a monotonic version. Erasure takes no key and reports counts: a repeat erases nothing more. A delete of one reservation has no counts to report, and once the row is gone a second request cannot tell "already deleted" from "never existed" without a stored record.
- **The feed.** Integrations mirror reservations from the event feed and its webhooks. Erasure emits `erased` with a `tombstoneHash` (a SHA-256 of the reservation id), but an erased reservation still exists and still reads. The `events` table names a reservation by id with no foreign key. Two tables reference `reservations` by foreign key: `table_allocations` (no cascade) and `self_service_links` (`on delete cascade`). `idempotency_keys`, `sent_emails`, `tombstones` and `waitlist.reservation_id` hold the id without one.
- **Bulk.** The contract has no bulk cancel or bulk status route. The staff app cancels many reservations by calling the single cancel route once per reservation inside one action (`sendFinalChange` in the assistant), and the assistant's `changeManyReservations` does the same, one request per reservation.

## Decision

1. **One route.** `DELETE /v1/venues/{venueId}/reservations/{reservationId}` (`reservation.delete`, C91) deletes one reservation. Only a `cancelled` or `no_show` reservation: they are over and hold no table. Any other status fails with `invalid_transition` (409), the code the engine already gives a status that cannot be reached from the current one, and nothing changes. Another venue's reservation, an unknown one and one already deleted fail with `reservation_not_found`, as on every route.
2. **Admin only, keys included.** The route sits behind `adminOnly`, like erasure, for the same reason: it cannot be undone, so a leaked `write` key or a `write` member must not reach it. An `admin` key may call it, as it may call erasure: an integration that holds `admin` is already trusted with every irreversible operation the venue has, and a staff-session-only rule would be a second, different line for the same risk. `read` and `write` keys and sessions get `forbidden`. In the staff app the owner, an admin, is the one who cleans up a day.
3. **Idempotency key and version, like the other reservation writes.** Erasure's no-key pattern does not fit, because a delete answers one reservation, not counts. The route requires `Idempotency-Key`. The transaction claims the key, locks the reservation, checks the status, then removes it and stores the key with kind `delete` and the next version (`version + 1`). A repeat with the same key answers the same `{id, version}` and deletes nothing more; the key used for another write fails with `invalid_request`. The answer is `{id, version}`, since there is no reservation left to return.
4. **What is removed, and what stays.** In one transaction: the reservation row, its `table_allocations` (deleted explicitly; their foreign key has no cascade), its `sent_emails` rows, and by cascade its `self_service_links`. No migration is needed. What stays holds no guest data: the reservation's earlier events (ids, type, version, channel and the staff actor label), a `tombstones` row with the hash (a cancel or an erasure has usually written it already), and the idempotency keys. Keeping the keys is deliberate: a replay of the key that created the reservation then answers `reservation_not_found` instead of booking it again. A waitlist entry that seated the reservation keeps its id; taking that seat back fails with `invalid_transition`, as it does for any walk-in that is no longer seated. The guest record the reservation was linked to is not deleted: it belongs to the guest, may have other visits, and stays under retention and erasure like any guest. Nothing else holds the reservation's name, contact, note or joined members.
5. **The feed says `deleted`.** The transaction appends one event of a new type, `deleted`, with the next version and the `tombstoneHash`. A new type rather than `erased`: an erased reservation still exists and reads, a deleted one does not, and an integration must drop it rather than blank it. The version is one more than the reservation's last, so a consumer that applies only newer versions applies it. Webhooks deliver it like any other event, with `tombstoneHash` in the body.
6. **Bulk is one request per reservation.** No batch body. It is what the contract and the app already do for cancelling many, the route stays one plain transaction with one lock, and each reservation's refusal is its own. The staff app sends the requests of one action together and reports how many were deleted and how many were not.
7. **Staff app.** In the Agenda's folded group of cancelled and no-shows, an admin gets Delete in each row's menu and one quiet action in the group's header that deletes the rows the group lists. Both ask first in the app's confirmation dialog, which counts the bookings and says it cannot be undone; only the confirming button is red.
8. **Assistant.** The general tool for bulk changes of reservations, `changeManyReservations`, gains the action `delete`, offered only to an admin (the route refuses anyone else). Its card lists the reservations, and like a cancel its approval is held for a few seconds with Undo before it is sent, because nothing takes it back. The general `changeApp` tool can reach the route too, as it reaches every route of the contract; the route's own checks still apply. No new tool, and nothing new is sent to the model: the rows it sees have no contact details (ADR-0027).
9. **MCP.** The stdio server gains `reservation.delete` (19 tools), marked destructive, with an optional idempotency key. It needs an `admin` key, as `reservation.erasure` does. Like erasure it is never one of the tools of the remote endpoint of ADR-0014: no remote token has `admin`.

## Consequences

- An owner can clear a day of mistaken bookings in one action, from the Agenda or by asking the assistant, and enter them again cleanly.
- Integrations must handle a new event type. One that ignores unknown types keeps a stale copy until it reads the reservation and gets `reservation_not_found`. The engine is pre-alpha, so no compatibility period is kept.
- History is lost on purpose: a deleted no-show no longer counts anywhere, and the trace of the reservation is gone. The feed keeps its earlier events until retention prunes them.
- A `write` member, and a platform with a `write` key, cannot delete. They cancel; an admin deletes.
- 26 deletes are 26 requests and 26 events. Each takes the venue's event lock briefly, as any write does.

## Alternatives considered

- **Reuse `erased` for the event.** Rejected: integrations already read `erased` as "blank the guest, keep the booking", and a deleted reservation has nothing left to keep.
- **No idempotency key, like erasure.** Rejected: erasure reports counts, so a repeat that erases nothing is still a truthful answer. A delete answers one reservation, and without a stored key a retry after a lost answer would get `reservation_not_found` for a delete that worked.
- **A batch body, `{ids: [...]}` on one route.** Rejected for now: the contract has no batch write for reservations, and the app already sends many single writes for bulk cancels. A batch route can be added later if a venue needs hundreds at once.
- **Let `write` delete.** Rejected for the reason of ADR-0019: the blast radius of a leaked booking key would include deleting history.
- **Soft delete (a hidden flag).** Rejected: the owner wants the records gone, and a hidden row still holds the guest's name and contact until retention.
- **Delete the guest record when it has no other visit.** Rejected for now: that is erasure, with its merge and audit rules, and the guest is often booked again at once. Erasure remains the way to remove a guest.
