# Floor layouts: several versions of the room, switched in two taps

Status: approved 2026-12-16. Not built. Builds on `feat/seating-plan`.

## Intent and why

A venue has one fixed set of tables today. When it rains, in winter, for a big group or for an event, the room
is different, and nothing in OpenCovers can say so: a table can only be deleted, and that is refused while
upcoming reservations hold it. Asked to clear the terrace for rain, the assistant moved the parties and the
seating suggestion put two of them back outside.

The owner's words: "users can have multiple configurations of the floorplan easily with great UX so they can
easily switch between different tables being unavailable during rain winter or just because or added tables or
joined together whatever they want for whatever reason", "they should also be able to specify for hours/events",
"also temp floorplan changes", "AI should also be able to help with that".

My reading of the why: online booking, free times and table suggestions should match the room as it really is,
without rebuilding the floor plan each time.

## Goals

1. Named layouts. Each starts from the normal floor plan and can close, add, join and move tables.
2. A layout applies by dates, weekdays and hours of the day, in any mix. It is not tied to a service.
3. Switching takes a layout and a length: the rest of today, until a time, or until changed.
4. Changes just for now, without naming a layout. They end by themselves unless set until changed.
5. Nobody is moved silently. Parties left without a usable table are named, and the seating plan resettles them.
6. Every part of the product uses the layout of the date and time in question.
7. The assistant can do all of it, as one card to approve.

## Non-goals and anti-goals

- No weather feed and no automatic switching on rain.
- No one-off opening hours. A layout can apply to one date and any hours of it, but does not open the venue.
- Furniture (walls, plants, the bar) is the same in every layout.
- No new MCP tools and no new event types in the signed feed.
- Failure, even if it works: staff cannot tell which layout is on; a guest books a closed table online; a switch
  moves a party without saying so; "just for now" is still on next week by surprise.

## Who can do it (decided by the owner)

- **Admin** and **Can edit**: create, change, delete, schedule and switch layouts, and make changes for now.
- **View only**: sees which layout is on and why.
- The normal floor plan stays admin only, as today.
- My call: layout writes need a staff session. Existing API keys with the write role were given out to change
  reservations, and should not gain the power to close tables.

## How it behaves

**Layouts follow the clock, not services** (the owner: "No layout per service"). At any moment exactly one layout is
on. A layout applies to whole days or to a from-to time the staff pick, whatever the opening hours are. Hours may run
past midnight; they belong to the date they start, and "today" lasts until that date's last opening hours close.

**A visit that crosses a change.** A party can be given a table only if the table, or the join, can be used like that
in every layout its visit touches. With the terrace closing at 19:00, a two-hour booking at 18:00 is not given a
terrace table. If the seats differ, the smaller number counts.

**Which layout is on**, first match wins:

1. A choice with an end: a date, some hours of it, or "until 22:00". If two overlap, the newer wins.
2. A choice "until I change it". A new one replaces the old one.
3. A schedule: dates, weekdays, hours, in any mix. When several match, the higher in the list wins. A new one goes on
   top, the order can be changed, and saving says which other schedule it replaces and when.
4. Normal.

Normal can itself be chosen, to switch a schedule off for a while. When a choice ends or is taken away, the next
match is on: Rain for tonight gives way to the Winter that was on "until I change it".

Switching now always takes effect now, so it ends a choice with an end that is on at that moment. Choices planned for
later stay, and the confirmation names the next one: an event planned for Saturday still gets its layout while Rain
is on "until I change it". Undo restores what was ended.

**What a layout holds.** Differences from Normal, never a copy:

- closed tables;
- extra tables, which exist only in layouts. Several layouts may use the same one, because it is one real table: its
  name, seats and area are the same everywhere, and editing them says which other layouts use it;
- joined tables: two or more tables that act as one, with their own number of seats;
- moved tables: position and rotation.

The name, seats and area of a normal table are never changed by a layout.

Later changes to the normal plan carry over. If a table is removed from the normal plan, layouts drop their
mention of it, and a join left with fewer than two tables ends.

**Changes for now** are a choice with the same lengths as a switch, holding its own full set of
differences and the layout it started from ("Rain, with changes"). Later edits to Rain do not alter it. It can be
saved as a new layout.

**Joined tables are still their own tables underneath.** A party at T1+T2 holds both T1 and T2, so the database's
no-overlap rule keeps working across layouts with nothing new to enforce. The layout says only that they go
together and how many seats they have. Auto-assign treats the pair as one table. It may still combine it with
others for a bigger party, as today.

**Tables outside the layout.** Auto-assign, online booking and free times never use them. Staff naming a closed
table, or only part of a join, are refused with a message that says which table and why. A change of time or
date, or a bigger party, that would keep such a table is refused the same way. Cancelling, editing details, a smaller
party, and seating or finishing a party are never refused for it. A guest who changes the party size online keeps the
table when it still fits, as today, and otherwise gets a free one from the layout; no guest sees a message about
layouts.

**Parties already there.** Switching is never blocked. Before it is confirmed, staff see how many booked parties
would need a new table, by day. Afterwards they are marked on the Floor screen and in the agenda, and
"Find tables" opens the seating plan of the first date concerned with them listed. The plan covers one calendar date, so parties after midnight are in the next date's plan, and the count by day
says so. The seating plan reports only parties the plan changed today; it needs a new kind of problem for a booked
party whose table the layout does not offer. Seated parties stay put and are not listed.

**A party that asked for an area the layout closes** can be suggested a table in another area. The suggestion says so
("asked for Terrace"), and the party's request stays on the reservation. As with every change of table, the guest gets
no email (ADR-0031).

**At the same moment.** A switch and a booking cannot cross: the change of layout takes the same locks that table
planning and table removal use, and a booking reads the layout inside its own transaction.

## What staff see

Floor screen, at the top. The button always names the layout; the line says why.

```
[ Rain ▾ ]  Until 23:30 today
3 parties need a new table          [ Find tables ]
```

The button opens a sheet (a dialog on a computer):

```
Layout now
  Normal
✓ Rain          3 tables closed
  Winter        Dec 1 to Mar 15
  Big groups    T1+T2 joined
+ New layout
Change tables just for now
```

Choosing one asks for how long (the rest of today is preselected), shows who would need a new table, and has one main
button, "Use Rain".

Editing a layout, or changing tables for now, uses the room itself: tap a table, then Close, Join or Move, and Edit on an extra table or a join;
"Add a table" sits below the room. Joining is tap one, Join, tap the others, then the seats, prefilled with their
sum. Closed tables stay visible, faded and labelled, never by colour alone. Nothing counts until "Save changes".
Everything works without dragging.

Settings has the same list of layouts with their schedules, next to the floor plan. View only sees the name and
the reason, with no button.

Red is for real conflicts, amber for parties that need a table. English and Spanish, 390 px first, light and dark.

### What staff are told

The owner: "Users should know what happened and easily be fixed if they can."

- After every change, one message says what is now true and until when, with Undo: "Rain is on until 23:30."
- Anything left to do comes with the button that does it: "3 parties need a new table" with "Find tables".
- A refusal names the table and the reason in plain words, and offers the way out when there is one: "Terrace 2 is
  closed until 23:30", with the free tables that fit. It never shows a code.
- When a layout comes on or ends by itself, the Floor screen says which one is on and why. Nobody has to have been
  watching.
- When someone else changed the layout, the line says who: "Ana turned on Rain."
- A failed save keeps the work and says how to try again.
- Someone who can only view is never offered a fix they cannot make.

## The assistant

It can tell which layout is on and why, and propose: create or change a layout, schedule it, switch, change tables
for now, go back. A proposal is one card showing the tables, the dates, and the parties that need a new table.
Nothing happens before Apply, and Undo restores what was there. It follows the role of the person asking.

## Approaches

- **A. Differences from the normal plan (chosen).** Edits to the normal plan reach every layout, table ids stay the
  same, and the no-overlap rule still covers the physical table. Cost: every place that reads tables must first ask
  which layout applies.
- **B. A full copy of the room per layout.** Simple to read. But each fix to the normal plan has to be repeated in
  every copy, and the same physical table would have several ids, so two parties could hold it at once.
- **C. Closed periods per table.** Small, and covers rain. It has no named setups, joins or added tables.

The owner approved A's behaviour ("start from your normal floor plan", "later changes to the normal plan carry over").

## Constraints

- The rules in `CLAUDE.md`: the contract and conformance cases come first, with ADR-0032; one transaction decides
  availability and booking; the database enforces no-overlap; generated migrations only.
- No new dependencies. Free, like the rest of the floor plan (ADR-0020).
- One function answers "which tables, with how many seats, for this stretch of time". Every reader uses it.
- A venue that never makes a layout sees no difference in any answer.

## Left to the builder

Table and route names, how differences are stored, exact copy (per `apps/web/src/i18n/README.md`), component structure.

## Done means

- The rain request, end to end: the terrace closes for tonight, nobody can be booked or suggested there by any
  route, the affected parties are resettled in the seating plan, and tomorrow is normal again.
- The same request works through the assistant with a real model.
- API, web, type, lint and publication checks pass, and the screens are judged from screenshots.
