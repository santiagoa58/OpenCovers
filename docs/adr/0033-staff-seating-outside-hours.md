# ADR-0033: Staff seat outside the hours, one table per party, and offered ways out

- Status: Proposed
- Date: 2026-12-16
- Deciders: maintainers (owner review pending)

## Context

A restaurant gets a list of guests for an event (a photo of a sheet, a spreadsheet, typed lines) and wants them seated.
Three things stood in the way:

- The event ran from 4 to 7 PM while the weekly hours opened dinner at 5:30. Every party before 5:30 failed with
  `outside_hours`, and the plan showed "fix N problems" for parties the owner had chosen himself. The weekly hours are for
  guests who book online; the owner's list is his own decision.
- The suggestion joined tables and seated one party across several, sometimes across areas, without anyone asking.
- When not everything fit, nothing said what could be done, and nothing that changed a party's visit should happen without
  the owner choosing it.

## Decision

1. **Staff may book outside the hours.** A write made in a signed-in session (`origin.channel` `staff`) is not held to the
   weekly hours, the weekday, the slot grid or the last seating. It is still held to notice, the booking horizon and blocked
   dates. Walk-ins, API keys, MCP and the widget keep every rule: a key may be a booking site. A reservation outside every
   service is stored under its home service: the service that serves the time, else the nearest service of that weekday
   (the later one on a tie), else the nearest of any day; `""` when the venue has none. The agenda, the floor and pacing
   group it there. The seating plan's check judges staff the same way, and the times it offers as a fix are the nearest
   times of the whole day that have a table.
2. **One table per party.** The suggestion gives each party one table that fits it and never joins tables or puts two
   parties at one table. A join the layout already declares is a table like any other. Joining neighbouring tables of the
   same area is offered as a fix, after another table and moving one other party, and is never applied by itself; tables of
   different areas are never offered together. A single booking with no single free table (a staff create without tables,
   which has nobody to ask) still takes the fewest neighbouring tables of one area. *Superseded for staff by
   [ADR-0035](0035-seating-parties-together.md): a signed-in staff session is asked instead; keys and the booking
   page still join.* Seating parties together, as one party, is added by ADR-0035 too.
3. **Visits are never shortened by themselves.** The suggestion keeps every party's visit. When parties the plan adds are
   left without a table, the answer offers one visit length for all of them (`suggestion.shorterVisits`) with the number of
   visits it shortens and the parties still left; the staff app shows it after the options that shorten nobody, and
   applies it only when tapped. The trials behind the offer use a tenth of the suggestion's search each, so its counts are
   a close estimate; the suggestion that runs once it is chosen is the real answer.
4. **A list is seated at once.** Adding a checked list puts each party at a table in one step that Undo takes back, and the
   plan says in one line how many got a table and how many are left, with the ways out: add tables (over the plan, without
   losing it), and the one shorter visit.

## Consequences

- The owner's list goes in as written; the only refusals left for staff are notice, the horizon and blocked dates.
- A plan still cannot be saved while a party has no table beyond the overbooking ceiling: the engine holds no reservation
  without a table past it (C24, C84). Changing that is a separate decision.
- Two parties never share a table. The database's exclusion constraint forbids it, and this ADR keeps that.

## Alternatives considered

- Waiving the hours for every channel: an API key may be a booking site, which should keep the weekly hours.
- Joining tables in the suggestion when it seats more: it decides for the owner, and it joined tables across areas.
- Shortening visits automatically to seat everyone: it changes what guests were told, without anyone choosing it.
