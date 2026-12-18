# ADR-0035: Seating parties together, seating instructions, and parties saved without a table

- Status: Proposed
- Date: 2026-12-16
- Deciders: maintainers (owner decisions of 2026-12-16 applied)

## Context

ADR-0033 gave every party a table of its own and stopped the engine from joining tables or shortening visits by itself.
On a sample event list (46 parties, 139 guests, 15 of them people coming alone) in a room too small for one table each,
that left the 15 people coming alone without a table, and the plan could not be saved until all of them had one. The
owner's words: do not join tables unless asked, tell the person who is left and what each way out would do, and let them
say who may sit together ("they can all sit together", "this person with that one, but not with that one"), with larger
parties (3 and more) seated first. Nothing new should be forbidden.

A first version let two reservations hold one table at once, with a share group in `table_allocations` and a changed
exclusion constraint. The owner rejected it: people who sit together are one party, so seating two of them together is
a change of reservations, not of the no-overlap rule.

## Decision

1. **People seated together are one party.** Parties the plan seats at one table become one reservation: everybody's
   guests, named after all of them ("Ana P. · Luis R. · Marta S.", 4 guests), their notes in its note. The database, its
   no-overlap rule and the contract of reservations do not change. Seating, finishing and cancelling apply to the party
   as one. When one person of it does not come, nothing has to happen: the reservation stays as it is, and the ordinary
   edit of party size or note is there if the person wants it.
2. **Joining happens in the plan's draft, before anything is saved.** The draft on the device (ADR-0031) keeps, on the
   joined party, the parties it was made of (`members`: each one's name, contact, note, time, size and stay as it was
   added). Undo, and "Separate" in the party's sheet, give each one back as it was added. Saving creates the one
   reservation through the existing seating plan write (one transaction, idempotency key, `created` event); the draft
   and its members go when the plan is saved or discarded. After that it is an ordinary reservation.
   <!-- TODO(adr): False now. reservations.joined (jsonb, apps/api/src/db/schema.ts, lib/joined.ts, migration 0051) stores the members, with their names and contacts, on the server, and decision 3 below says so. Rewrite decision 2 and this storage choice to say the members are stored with the reservation. The code is right. -->
   **Storage choice: none on the server.** The members live only in the draft, which already holds names and contacts of
   new parties until they are saved. A members column would store more guest data for a step the owner does not want
   (taking one person out of a saved party), and a joined reservation of guests would need erasure and retention rules
   of its own. Joining saved reservations (cancel some, grow one) is not offered.
3. **Parties arriving at the same time, saved or not, with or without a contact.** A joined party has one time, so
   only parties of one arrival time are joined, by the suggestion or by hand ("Seat with" in the sheet lists only
   those). A party already seated is never joined. Two parties kept apart are never joined, and preferably not seated
   at neighbouring tables. Changed December 2026, on the owner's word that saving a plan keeps the work and does not
   settle the seating:
   - A saved reservation is joined like a party the plan adds. The plan replaces it: the check and the save take the
     reservations to replace in `cancel`, and the joined party is created. A cancel marked `replaced` sends no
     cancellation email, since the guest is still booked.
   - A party with a contact is joined too. The joined reservation has no contact of its own.
   - The joined reservation keeps who it is made of (`joined.members`: name, contact, guests, note, stay; and `byHand`
     when a person joined them), so the plan can take it apart after it is saved: the joined reservation is replaced
     by its members, each a reservation again with its contact. A change of the seating instructions takes apart what
     a suggestion joined, saved or not, and leaves what a person joined.
   - Undo after a save books each replaced reservation again exactly as it was saved, as a new reservation.
   - An erasure by a contact covers a joined reservation one of whose members gave it, and blanks the whole
     reservation, `joined` included. Retention treats `joined` as personal data.
   - Still open: a member with a contact gets no email about the joined reservation (no reminder, no link to it).
     Its earlier confirmation links to the reservation that was replaced, which reads as cancelled.
4. **Seating instructions live in the plan on the device and come with each check** (as ADR-0031 keeps plans there):
   `shareUpTo` (1 = people coming alone, `any`), named `shareSets`, `keepApart` pairs and `firstFrom` (default 3).
   Without an instruction to seat parties together everything is as before: one party per table. With one, sharing is
   part of the one seating model of ADR-0036, solved exactly in the same solve: parties of a size the person lets
   share are one circle, each named set another, and a table may be shared by parties of one circle that arrive at the
   same time, when all their guests fit its seats; a party shares only within one circle, so a named set is never
   mixed with others. Two parties kept apart never share a table, and sitting at neighbouring tables at the same time
   costs a goal of its own. After who is left without a table comes the fewest parties seated at a table another party
   already has: parties share only when that seats more, never otherwise. A seated or pinned party keeps its tables to
   itself. The suggestion marks them `joined`; the plan joins each table's group and tells it in one line ("3 people
   coming alone sit together at T2"). Parties of `firstFrom` and more come first, then `seatFirst`.
5. **What is left is said, with options; nothing is applied.** The answer names who has no table and why
   (`too_large`, `kept_apart`, `full`) and offers the smallest size of party that seating together would seat everyone
   with, else the one that seats the most, with its effect (`shareOption`: parties, guests, tables used instead of one
   each, still left), next to the shorter visits of ADR-0033. The sizes tried are those of the parties that may be
   joined, below `firstFrom`: the larger parties are the ones seated first, never asked to squeeze together. Each size
   tried is one solve, and no offer is worked out when nobody is left. The staff app shows the options that change nobody's time first: "Seat people coming
   alone together", then adding or changing tables, then shorter visits.
6. **A plan can be saved with parties still waiting for a table.** In a signed-in staff session the overbooking ceiling
   does not stop a plan from leaving `booked` parties without a table. They keep their reservation and show "Needs a
   table" in the plan, the agenda and the floor list, which lead back to the plan of that day. The other problems of C83
   still stop the save.
7. **No join of tables a person did not ask for.** A single booking by a signed-in staff session without tables gets
   one table or fails with `no_suitable_table`, naming joinable neighbouring tables of one area in `details.joinable`;
   the dialog and the assistant offer that join by name, the nearest times and picking tables by hand. Keys and the
   booking page, which have nobody to ask, still join (ADR-0033).
8. **Tables added from the plan are for that date unless the person keeps them.** "Add tables" and "Change a table" in
   the plan offer "Only on <date>" first: an extra table of a layout choice for that date (ADR-0032), so the normal room
   and every other day's online availability stay as they were. "Keep these tables" writes them to the normal room. A
   table's seats can only change in the normal room: a layout cannot change the seats of a normal table.
   Changed December 2026: saving a plan no longer drops the instructions. What stays on the device for that day is the
   instructions and the parties kept at their table, about the reservations still there (no names or contacts), so the
   next suggestion and the next turn of the assistant follow them; discarding the plan, the day passing, a week without
   an edit and signing out still clear them. `otherTimes` `later` keeps the other times a fix offers after the party's
   own. A booked party whose time has passed is not joined.
9. **The assistant records instructions with one app-run tool** (`setSeatingRules`), which changes the plan's
   instructions as one undoable step and seats again, answering who has no table, why, and each option with its effect.
   Changed December 2026 by ADR-0038: the assistant joins parties or changes a time only under a person's word or rule,
   sees the rules in force in every answer, and `otherTimes` left out means a time changes only when someone asks.

## Consequences

<!-- TODO(adr): The joined column needed migration 0051, and decision 3 adds erasure and retention rules for it. Remove "No migration" and name the migration. -->
- No migration, no change to the exclusion constraint, the event feed or idempotency: a joined party is one created
  reservation, written like any other new party of a plan.
<!-- TODO(adr): Contradicts decision 3: after a save the plan can take a joined reservation apart again (joined.members is stored) and Undo books the replaced reservations again. The bullet below says people with a contact are not joined, but decision 3 joins them. Rewrite both bullets to match decision 3. -->
- Undo and Separate work only while the plan is a draft. Once saved, a joined party can be changed like any reservation,
  not taken apart.
- A joined party has no contact, so nobody of it gets the plan's emails. People with a contact are not joined.
- A plan's instructions are not stored on the server, so another device does not see them.
- Bookings without a table are something the staff app shows as work to do (amber), not an error.
- Sharing costs no extra search: it is rows of the same model. A day without instructions has exactly the model it had.
- ADR-0033 decision 2 no longer holds for a single staff booking.

## Alternatives considered

- Two reservations on one table, with a share group in the exclusion constraint (the first version): rejected by the
  owner; it weakens the one-table-one-party rule for something that is a change of reservations.
- A `members` column on the reservation, so a saved party can be taken apart: more guest data stored, with erasure and
  retention to match, for a step nobody needs; a person who does not come changes nothing.
- Joining saved reservations (cancel all but one, grow it): touches bookings guests made and were told about.
- Storing instructions on the server per day: plans are drafts on the device (ADR-0031); one place for both is simpler.
