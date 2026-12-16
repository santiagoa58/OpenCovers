# ADR-0032: Floor layouts are differences from the normal plan, and the engine follows the one that is on

- Status: Accepted
- Date: 2026-12-16
- Deciders: the owner

## Context

A venue had one set of tables. Rain, winter, a big group or an event changes the room, and the only way to say so was to delete a table, which is refused while upcoming reservations hold it (ADR-0030). Asked to clear the terrace for rain, the assistant moved the parties and the seating suggestion put two of them back. The design is in `docs/superpowers/specs/2026-12-16-floor-layouts-design.md`.

## Decision

**A layout is stored as what it changes** of the normal floor plan: closed tables, extra tables, joined tables with their seats, and moved tables. Changes of the normal plan reach every layout.

**Layouts follow the clock, not services.** At any moment one layout is on: a choice with an end, the newest first; then a choice kept until someone changes it; then the first schedule in the venue's order that applies; then the normal plan. A day lasts until its last opening hours close, also after midnight.

**A visit gets what is there for all of it.** A table or a join is offered when every layout on during the visit offers it, with the fewest seats it has in them.

**A join is its tables.** A party at a join holds each of its tables, so the exclusion constraint guards joins with nothing added. The layout says only which tables go together and how many seats they have then.

**One module answers for every reader.** `lib/layout-room.ts` is pure and works on rows read once. Automatic assignment, named tables, free times, the booking page, the floor, pacing and the seating plan all ask it. A venue without layouts gets the answers it got before.

**Nobody is moved by a switch.** Booked parties whose tables are not offered are listed (`needTable`), and the seating plan reports them as problems with fixes. A party that is seated stays. A party may be given a table outside the area it asked for only when the layout closed tables there.

**One lock and one version.** Every change of layouts takes the planner's lock, and so does every write that names tables, so a booking sees the room before or after a switch and never in between. The caller sends the version it read; a repeat or a late change fails with `layouts_changed` and the name of who changed them. That is why these routes take no idempotency key. The last change keeps what it replaced, so it can be undone once.

**Admin and Can edit change layouts, and only signed in.** Keys with the `write` role were given out to change reservations and do not gain the power to close tables. The normal plan stays with admins.

## Consequences

- Staff can close, join and add tables for a time, plan it ahead and take it back.
- Every new reader of tables has to ask the module. Reading `tables` directly gives the normal plan and the extra tables.
- Creating or changing a reservation at named tables now waits for the venue's planner lock, as automatic assignment did.
- A whole-day choice keeps the end it had when it was made. A later change of opening hours does not move it.
- Extra tables live in `tables` with `layout_only`, so names and holds work as for any table. `venue.listTables` lists them marked.

## Alternatives considered

- **A full copy of the room per layout.** Every correction would have to be repeated in each copy, and one real table would have several ids, so two parties could hold it at once.
- **Closed periods per table.** Enough for rain, and nothing else that was asked for.
- **A layout per service.** Rejected by the owner.
