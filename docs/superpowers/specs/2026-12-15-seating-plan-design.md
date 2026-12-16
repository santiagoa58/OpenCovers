# Seating plan: fit a whole day, with suggestions

Status: built 2026-12-16 on `feat/seating-plan`. Written 2026-12-15. Where the build differs, "As built" at the end counts.

## Intent and why

A venue fills up one booking at a time, and then an event arrives: a list of twelve parties with fixed
arrival times, one party that must sit at a named table, one that always stays long. Today the staff member
has to fit them by hand, one reservation at a time, and each change is real the moment it is saved.

The seating plan is a worksheet for one day where nothing is real until Apply. The staff member can add
parties, overfill the room on purpose, see exactly what no longer fits and why, take a suggested fix with one
tap, and settle everything before a single reservation changes.

The owner's own words for the priorities:

- "Usually, the time is set. […] I would prefer the seat to be the one thing that we change."
- "I should be able to work through this, keep everything smooth and simple, not be overwhelmed, and be able
  to settle everything by the end and optimize it."
- "If you do a recalibration, it shouldn't apply automatically, but you should be able to do that in the
  background and then raise any concerns."
- "It should be deterministic, and we should be able to optimize it consistently every single time."
- "Maybe you don't want to use AI, or we run out of credits, or the AI is not responsive […] I should still
  be able to make all of these changes."

## Goals

1. Add parties to a day's plan, one at a time by hand, or many at once from a list the assistant reads:
   a file, a photo or pasted text.
2. The arrival time is fixed by default. The table is what moves. A new time is the last fix offered.
3. Pin a party to a table ("keep at T5"). A pinned party never moves when tables are suggested.
4. Give one party a longer or shorter stay than the venue's usual length, and see what that does to the day.
5. A party with no table can stay in the plan, marked as a problem, while the staff member makes room.
6. Every problem is named in plain words and comes with ranked fixes that change only the plan.
7. "Suggest tables" proposes where everyone goes. Same plan in, same answer out, every time.
8. The plan is checked in the background after each edit. Nothing is applied automatically.
9. The unfinished plan survives a refresh, a closed tab and a closed browser, on that device.
10. Apply is all or nothing. The database still decides: no double booking can come out of a plan.
11. The assistant can open, read and edit the same plan. Every action also has a button, and the worksheet
    works when the assistant is off, out of credits or not answering.
12. Phone-first: usable at 390 px wide, in the light and the dark palette, in English and Spanish, and at
    large text sizes.

## Non-goals

- No offline use. The check, the suggestions and Apply need the engine. (Decided by the owner.)
- No shared plans. The draft lives on one device; a colleague cannot open it. No new database table.
  (Decided by the owner: "you don't need to add any modifications to the database".)
- No plan that spans several days. One plan is one venue and one date.
- The assistant does not place parties. It asks the engine and explains the answer.
- No learning of how long a named guest stays. The stay length is typed by a person.
- No change to the guest booking widget or to the MCP server in this work.
- No stay control on the ordinary reservation panel in this work (a natural follow-up).
- No reader of lists written by us. The app has no parser for spreadsheets, CSV files, PDFs or pasted
  text. A list of any kind is read by the assistant's model and handed back through one tool.
  (Decided by the owner: "We're not going to add any custom logic for this file stuff, other than the
  tools needed by the AI.")

## Anti-goals (it fails if this happens, even if it technically works)

- A guest is moved, re-timed or emailed without a person pressing Apply on a summary that said so.
- The same plan gives two different suggestions on two tries.
- A wall of red: twenty problem rows with no order and no way forward.
- A suggestion that quietly changes a time when a table change would have done it.
- The worksheet needs the assistant for anything.
- A cancelled reservation appears because someone rearranged tables.

## Constraints

From the repository's rules (`CLAUDE.md`), which this design keeps:

- One transaction decides availability and booking. The exclusion constraint in PostgreSQL enforces
  no-overlap; application code only predicts it.
- Every write carries an idempotency key and produces a monotonic version per reservation.
- A venue's data is isolated.
- Store the minimum guest data. The device draft is new guest data at rest in a browser (see "The draft").
- The contract comes first: `docs/contract/openapi.yaml`, `conformance.md` and `conformance-status.md`
  change together, and the decision goes in `docs/adr/` (next number: 0030).
- Every visible string is in `apps/web/src/i18n/catalog/` in English and Spanish.

From what exists today:

- `POST /v1/venues/{venueId}/seating-plan` (`apps/api/src/lib/seating-plan.ts`) applies table and party-size
  changes for existing reservations atomically, with `expectedVersion` per reservation. It cannot change a
  time or a stay, and cannot create a party. **It is not in `openapi.yaml` today**; this work documents it.
- The engine already picks tables: fewest tables first, then fewest spare seats
  (`pickCombination` in `apps/api/src/lib/reservations.ts`). A party that asked for a zone gets tables of
  that zone only; a party with no zone may be given any free tables, even from different zones. There is no
  adjacency rule.
- A venue may allow a number of guests to be booked without a table (`overbookingCeiling`, conformance case
  C24, 0 by default). Such a booking has no tables and is legitimate.
- A reservation already carries its own length (`durationMinutes` at creation). The modify route cannot
  change it. The venue's usual lengths are `turnTimes` (by party size).
- The staff app has "Edit seating plan" in the floor's "…" menu
  (`apps/web/src/components/floor/seating-plan-dialog.tsx`, `lib/seating-draft.ts`,
  `lib/planning-conflicts.ts`): move existing parties between tables for a day, Undo steps, Apply. The draft
  is kept in memory only and is lost on refresh.
- The assistant's tools run on the server and call the HTTP API
  (`apps/api/src/lib/assistant/tools.ts`). A change tool shows a card with Apply and Dismiss.
- Every staff change to date, time, party size or tables emails the guest today (`app.ts`, modify and
  seating-plan routes), when the venue has email on.

## Approaches

**A. The engine calculates; the device holds the draft. (Chosen.)**
A new read-only endpoint takes the whole plan and answers with problems, fixes and, when asked, a suggested
placement. The existing apply endpoint grows to carry times, stays and new parties. The worksheet keeps the
draft in the browser and asks the engine after each edit.
Trade-offs: one calculation serves the app, the assistant and later the MCP server; it reads the real
allocations, including bookings that cross midnight and changes made by a colleague a second ago; it can be
conformance-tested. It needs the network for every check, which the owner accepted.

**B. The browser calculates.**
The placement logic lives in the staff app and works on the reservations it has loaded.
Trade-offs: instant and network-free, but the table-picking rules would exist twice (engine and app) and
drift; the assistant, which runs on the server, could not use it; no conformance case can cover it.

**C. Plans saved on the server.**
A plan is a stored record that anyone on the team can open.
Trade-offs: sharing and hand-over between devices, at the cost of a new table, new contract surface, retention
and erasure rules for draft guest data, and conflict handling between two editors. The owner ruled out
database changes for this.

A was chosen because it keeps one source of truth for "does this fit" (the engine), keeps the database
unchanged, and makes the assistant an optional client of the same calculation instead of a second brain.

## What the staff member sees

### Words

| In the app (English) | Meaning |
| --- | --- |
| Seating plan | The worksheet for one day |
| Party | One reservation in the plan, existing or new |
| Stay | How long the party keeps its table ("Stay 2 h") |
| Usual stay | The venue's length for that party size |
| Keep at T5 | Pin: this party does not move when tables are suggested |
| No table yet | A party in the plan without a table |
| Problems | What stops the plan from being applied |
| Suggest tables | Ask the engine to place every party that is free to move |
| Apply plan | Make the plan real, all of it or none |

Spanish wording is written with the catalog, not translated word by word.

### Getting in

- A visible **Plan seating** button on the floor and the agenda (today it hides in a "…" menu).
- When the device holds an unfinished plan for the day on screen, a banner says so:
  "Unfinished seating plan · 3 changes · 1 problem" with **Continue** and **Discard**.
- The assistant can open it ("plan Saturday").

### The worksheet (phone)

```
Seating plan · Sat, Dec 19                       [Close]
21 parties · 78 guests · 2 problems
[All day] [Lunch 9] [Dinner 12]
────────────────────────────────────────────────
⚠ 2 problems                         [Show first]
────────────────────────────────────────────────
LUNCH · 13:00 to 16:00                   9 parties ▸
DINNER · 19:30 to 23:30                 12 parties ▾
19:30
  Okafor · 6        T6        Stay 2 h      📌
  Ruiz · 4          No table yet            ⚠
     No table for 4 is free at 19:30.
     → Join T3 + T4          → Move Lee to T2, seat Ruiz at T5
     → Other times: 19:00 · 20:15
20:00
  Lee · 2           T5 → T2   Stay 1 h 30   changed
  …
────────────────────────────────────────────────
[+ Add party] [Add a list ▾] [Suggest tables]   [Review and apply]
```

- **One plan is one calendar day**, for example Saturday the 19th. Friday is a different plan.
- **The whole day is on one screen**, under one heading per service. A service is a meal period the venue
  set up in Settings, such as Lunch 13:00 to 16:00 and Dinner 19:30 to 23:30. A heading can be folded.
- **The chips at the top only narrow what is shown** (All day, Lunch, Dinner). They appear only when the day
  has more than one service. They never change what is checked: the check, the problems and "Suggest tables"
  always look at the whole day, so a lunch that runs long into dinner is caught.
- **What decides a clash is each party's own time at the table**: from its arrival to the end of its stay.
  Ruiz at 20:30 with a stay of 2 h holds the table from 20:30 to 22:30.
- **Each row is one party**: name, guests, table, stay, and marks for pinned, changed and problem.
  Parties are grouped by arrival time.
- **Tap a party** for a bottom sheet with, in this order: Table (the app's existing table picker, showing
  which tables are free for that party's time and stay), Keep at this table, Stay (usual stay shown; − 15 /
  + 15 minutes), Guests, and last, under "Change the time", Time. Then Reset this party, and for a party
  added in the plan, Remove from plan.
- **Changed parties** show old → new, so nothing is changed silently.
- **Undo and Redo** for every edit, including "Suggest tables" as one step.

### The worksheet (tablet and desktop)

The same list on the left and, on the right, a **timeline**: one row per table, time across, one block per
party. A longer stay visibly grows its block; an overlap is drawn where it happens. A party can be dragged
to another table row. On a phone the timeline is a second tab ("Parties | Tables") that scrolls sideways
with the table names fixed.

### Problems and fixes

A problem is written as a sentence about a party, never as a code. The kinds:

| Problem | Example sentence |
| --- | --- |
| No table yet | "Ruiz (4) has no table." (Not a problem while the venue's overbooking allowance covers the party; see below.) |
| Two parties, one table | "Ruiz and Lee are both at T5 from 20:00 to 20:30." |
| Table too small | "T2 seats 2; Ruiz is 4." |
| Not enough seats at that time | "At 20:30 the plan has 46 guests and 40 seats." |
| Outside opening hours | "22:45 is after the last seating of Dinner (22:00)." |
| Changed by someone else | "Lee was changed by a colleague since you started." |
| Table no longer exists | "T9 was removed." |

Each problem carries its fixes, always in this order; a kind that does not apply is left out:

1. **Another table** that is free for the party's time and stay.
2. **Joined tables** that are free together.
3. **Move one other party** that is not pinned, to free a table ("Move Lee to T2, seat Ruiz at T5").
4. **A shorter stay**, with the exact length that makes it fit ("Fits if Okafor stays 1 h 45 instead of 2 h").
5. **Another time**, the nearest earlier and later arrival that fits. Always last.

When seats are short for the whole room, the problem says so and offers what can help: another time, or
"Add a table" (a link to Settings → Room). The plan cannot invent seats.

**Parties without a table, and the overbooking allowance.** The plan follows the rule an ordinary booking
follows. With the allowance at 0 (the default), a party without a table is a problem and blocks Apply. With
an allowance, parties without a table are accepted up to it, at any one time, exactly as the engine accepts
them today. They show a grey note, "No table · within your overbooking allowance (6 of 10 guests)", not a
problem, and do not block Apply. A stored booking that already had no table and that the plan did not touch
never blocks Apply.

**A join across rooms** is offered only when the party has no zone, as the engine does today, and its label
names the rooms: "Join T3 (Main) + B1 (Bar)".

Tapping a fix changes the plan only, as one undoable step.

**How a problem looks** (changed while building, after a first version was cluttered). The row says what is
missing once. The smallest fix is one button; the others wait behind "2 other options". Labels speak from the
party's side ("Seat at P3"), and name a party only when it is somebody else. A party that only needs a table is
amber, because it is work to do; red is for what cannot be, such as two parties at one table. The bar
at the bottom says how much is not saved and how many problems are left. **Save changes** is always there and
waits until they are fixed, with **Show problem** beside it; **Check again** takes their place when saving was not
answered.

### Suggest tables

One button, with **Seat first** beside it: Biggest groups, Most guests or Most parties. It is set where the
work happens, not in Settings, is kept with the draft, and changing it changes nothing until tables are
suggested again. The engine returns a placement for every party that is free to move; the worksheet shows it as
a preview: "Suggested: 4 parties move, 2 new parties seated, 1 still without a table" with the list, and
**Use this** or **Not now**. Using it is one undoable step. Nothing is applied to real reservations.

### Adding parties

- **Add party**: name, guests, arrival time, and optionally a table, a stay and a note. The same controls as
  the new-reservation form.
- **Add a list** takes a file, a photo or pasted text and gives all three to the assistant to read: see
  "A list read by the assistant". Nothing joins the plan until the person confirms the review table.
- Without the assistant (off, out of credits, not answering) parties are added one at a time with **Add
  party**. Everything else in the plan works the same.
- A new party may be added with no table and with a table that is already taken. Both are allowed in the
  plan and shown as problems.
- **A table chosen by a person is kept.** When someone picks a table by hand for a party, or names one for a
  new party (in the form, or on a list the assistant read, `Ruiz x4 T5`), "Keep at this table" turns on by itself and can
  be turned off. A table that came from "Suggest tables" or from a fix is not pinned.

### A list read by the assistant

The staff member picks a file, takes a photo with the phone's camera, or pastes text: a photographed sheet
of paper, a screenshot of a message, a PDF from an event organiser, a spreadsheet, a few lines copied from
an email. The picker does not filter by file type. The app does not open or convert the file: it goes to
the assistant's model as it is, and pasted text goes as text.

What the model can take decides what works, not the app:

| What is sent | Today |
| --- | --- |
| Photo or image | Taken by all three models of the picker. |
| PDF | Taken by all three models of the picker. |
| Pasted text | Always works: it is ordinary text. |
| Spreadsheet (Excel, CSV) and other documents | **Not verified.** The gateway's documentation names images and PDFs only. The model's own provider accepts spreadsheets, but the gateway may route a request to a provider that does not. The build must try each type with a real gateway key and, for a type that is refused, say so plainly ("This model cannot read an Excel file. Try a PDF, a photo, or paste the rows.") instead of failing silently. |

Two things in the server change for this, and nothing else: the attachment check, which today refuses
everything except images and PDFs, lets other file types through to the model; and the file picker stops
filtering. The 8 MB limit stays.

**How the assistant reads it.** The app sends the file with a fixed instruction, using the model chosen in
the assistant's picker and the existing attachment limit (8 MB). The model does not answer in prose and does
not decide what happens next. It can only hand back what it read through one tool the app gives it,
`reportGuestList`, whose shape the server checks:

- `rows`: for each party, `name`, `guests` (a whole number), `time` (24-hour `HH:MM`), and when the list says
  so `tableName`, `stayMinutes` and `note`; plus `asWritten`, the line as it appears on the page, and
  `unsure`, the fields the model could not read with confidence.
- `date`, when the page states one.
- `skipped`: lines that are not parties (headings, totals), as written.

The tool has no field for a phone number or an email address, so contact details on the page never enter
the plan this way. They are still inside the file that is sent: nothing can strip a phone number out of
a photo or a PDF before the model sees it, and the AI SDK has no built-in filter for personal details. What
the SDK and the gateway do offer is a routing rule, `zeroDataRetention`, that sends a request only to
providers that have agreed not to keep it. The requests that carry a list set it. All three models of the
picker have such a provider today; the build confirms it with a real key, and a request that finds none
fails with a clear message rather than falling back to a provider that keeps data. The app, not the model, matches each `tableName` to a real table; a name that matches
none is marked as unclear. The app, not the model, checks every time and number again. A reply that is not
this tool call counts as a failed read.

**The review table.** One row per party with editable cells (name, guests, time, table, stay, note), the
line as written shown beside it for comparison, unsure cells marked, a tick box per row, and the skipped
lines listed underneath. A date on the page that differs from the plan's date is called out before
anything else. The button says how many: "Add 12 parties to the plan". After that the parties are ordinary
plan entries: checked by the engine, shown with problems and fixes, and real only after Apply.

**When it cannot be read.** With the assistant off, out of credits or not answering, Add a list says
"Reading a list needs the assistant" with the reason, and offers Add party instead. A list the model cannot
read, or a file type it refuses, gives "Could not read this list" with Try again and the same way out.
Nothing is added by half.

**What the person is told.** Under the upload button: "The file is sent to the AI provider to be read." This
is the assistant's existing rule for attachments (ADR-0027); here it is said where the choice is made.

Reading a list is the one step of the seating plan that is not the same every time. The tool fixes the
shape of what comes back (a name, a whole number, a time), and the app checks every value against the
venue's tables and hours. Neither can tell that a handwritten 7 was read as a 1. That is why it ends in a
table a person confirms, with the line as written beside each row, and why everything after it is the
engine's.

### Review and apply

"Review and apply" opens a summary before anything is real:

- Counts: new parties, table changes, stay changes, time changes.
- **Who gets an email**, by name: only guests whose time or party size changed, and new parties with a
  contact. A table-only move emails nobody.
- Apply is disabled while a problem remains, and says which.

After Apply, a notice offers Undo. Undo is one all-or-nothing plan, the opposite of the one applied: it
restores tables, stays and times, and cancels the parties the plan created.

Guests' emails go out when the plan is applied. So an Undo that would email anyone again (a time going back,
a new booking being cancelled) first shows the same kind of summary, "Undo will email 2 guests: …", and
needs one more tap. An Undo that only moves tables back happens at once and emails nobody. A party the plan
created and Undo cancels stays visible among the day's cancelled reservations: it was a real booking, briefly.

If the engine refuses (a colleague booked the table a second ago), nothing is applied, the plan is kept, and
the refused party is shown as a problem with fresh fixes.

## The check and the suggestion (engine)

New read-only route: `POST /v1/venues/{venueId}/seating-plan/check`. It changes nothing and needs no
idempotency key.

**Request**

- `date`. The check always covers the whole date.
- `seatFirst`: `biggest_groups` (default), `most_guests` or `most_parties`. Used by `suggest` only.
- `mode`: `check` (report problems and fixes for the plan as given) or `suggest` (also propose tables).
- `parties`: the edits. An existing party is `{ id, expectedVersion }` plus only what the plan changes:
  `tables`, `partySize`, `time`, `durationMinutes`, `pinned`. A new party is
  `{ clientId, time, partySize, durationMinutes?, tables?, pinned?, zone? }`. No names and no contacts are
  sent; the check does not need them.

Every booked or seated reservation of that date that is not listed counts as it is stored.

**Response**

- `parties`: for each party of the date, its resulting `tables`, `time`, `durationMinutes`, and `moved`.
- `problems`: each with a `kind`, the parties and tables involved, the figures for the sentence (seats,
  guests, times), and its `fixes` in the order above. Each fix is a small list of plan edits the app can
  apply to the draft.
- `summary`: parties, guests, and for the busiest moment, guests against seats.

**Rules of the suggestion (`mode: suggest`)**

Never moved: a seated party, a pinned party, and any party of another date. Free to move: every other booked party of the date, including ones the plan did not touch.

One hard rule comes first: **a party that has a valid table in the plan as sent keeps a table.** It may be
given a different one, but the suggestion never takes a seated-somewhere party's place away to fit others.
Making room by un-seating someone is a person's decision, made by hand in the worksheet.

Within that rule, the answer is the best placement under these aims, compared strictly in this order:

1. Who gets a table when not everyone fits, by the plan's **Seat first** choice (the owner, 2026-12-16:
   "it should prioritize parties with big groups, but this should be easy to configure while doing this
   kind of work"):
   - **Biggest groups** (the default): a larger party is never left out so that smaller ones fit.
   - **Most guests**: the most guests have a table; then the most parties.
   - **Most parties**: the most parties have a table; then the most guests.
2. The fewest parties change table, measured against the plan as sent (so a table the staff member or an
   accepted fix chose is kept when it can be). `moved` in the response means "differs from the plan as
   sent". The worksheet's "changed" mark still compares with the stored reservation.
3. The fewest tables are joined.
4. The fewest seats are left empty at occupied tables.
5. Ties are broken by arrival time, then table name, then party id, so the result never depends on chance,
   on the order of the request, or on the clock.

A party is only placed where its zone allows (a party with no zone may sit anywhere, as today), where the
seats cover it, and where the table is free for its whole stay. The suggestion always tries to give every
party a table; the overbooking allowance only decides whether a party left without one blocks Apply. The suggestion never changes a time, a stay or a party size; those appear only as fixes.

The search is bounded so the answer comes back quickly (target: under one second for 60 tables and 300
parties). With a bounded search the answer is the best found, not a proven optimum; the response says
`complete: false` when the bound was reached. The exact search method is left to the builder, within the
aims above and the determinism rule.

## Apply (engine)

`POST /v1/venues/{venueId}/seating-plan` keeps its shape and grows:

- A change may also carry `time` and `durationMinutes`.
- A new `create` list: `{ clientId, time, partySize, durationMinutes?, tables, guest?: { name, contact },
  commentary? }`.
- A new `cancel` list, `{ id, expectedVersion }`, used by Undo to take back parties a plan created, inside
  the same transaction.
- `tables` may be empty, for a change and for a new party. An empty list passes only under the overbooking
  ceiling check the engine already applies to an ordinary booking (C24); otherwise the whole plan is refused
  with `no_suitable_table`. This also lets Undo put back a booking that had no table before.
- The body carries the plan's `date`. Every party's date is that date.

One transaction, one idempotency key for the whole plan. All moving allocations are cleared first and then
written, so swaps work, as today. A time is checked against the same opening-hours rules a staff booking
meets. The exclusion constraint has the last word; a conflict returns `slot_taken` and nothing is applied.
Each changed reservation gets its next version and a `modified` event; each new one a `created` event.
Each cancelled reservation gets a `cancelled` event. The response names the reservations created, with
their versions, so Undo can cancel them. After the transaction, emails follow the rule below; a cancelled
party with a contact gets the usual cancellation email.

## Who gets an email (decided by the owner)

A guest is emailed about a change **only when their date, time or party size changed**. A change of table
alone emails nobody. This applies to an applied plan and, for consistency, to the ordinary modify route,
which today also emails on a table-only change. A new party with a contact gets the usual confirmation.

My call, not the owner's: a stay-only change emails nobody either, although the calendar entry in the
confirmation email carries an end time. The guest booked an arrival, not a length.

## The draft (device)

- Kept in the browser's local storage, one draft per venue and date, saved on every edit.
- It holds: for an existing party, its id, the version it was read at, and only the edits; for a new party,
  what was typed (name, guests, time, table, stay, note, contact if given); and the pins. The Undo history
  is not kept across a reload.
- Guest data at rest in a browser is new for this app. To keep it small: a draft is deleted when it is
  applied or discarded, when its date has passed, after 7 days without an edit, and when the staff member
  signs out. Existing parties are stored by id only, never by name.
- When the worksheet opens with a draft, it reads the day again. A party that a colleague changed since is
  marked "changed by someone else" with **Keep my edit** or **Use theirs**; parties the draft did not touch
  simply show their current state.

## The assistant

The plan lives in the browser, and the assistant's tools run on the server, so the plan tools are
**client tools**: the server declares them without running them, and the staff app answers them from the
open worksheet.

- `openSeatingPlan(date)`, `readSeatingPlan()`: counts, parties (names, guests, times, tables,
  stays, pins; no contact details, as with every assistant tool), problems and their fixes.
- `editSeatingPlan(edits)`: add parties, set a table, pin, set a stay, set a time, remove a new party.
- `suggestSeatingPlan()`: runs the engine's suggestion and returns its summary.

These tools change the draft only, so they do not ask for approval one by one; each shows as a step in the
worksheet that Undo takes back. Applying the plan is never a tool: the person presses Apply on the review.
The assistant's instructions say: change tables before times, never state a placement that did not come from
the engine, and when the plan has problems, say how many and offer the first fix.

- `reportGuestList(rows, date?, skipped)`: what the model read from a file, a photo or pasted text, in the
  shape described under "A list read by the assistant". The app answers it by opening the review table.

A guest list dropped into the chat ("add these to Saturday") goes the same way: the model calls
`reportGuestList`, the worksheet opens on that day with the review table, and the person confirms. This
replaces today's "one reservation card per row" for lists longer than a few rows.

The model is the one chosen in the assistant's picker. The picker offers a fixed list with GPT-6.1 Terra as
the default (ADR-0027, amended 2026-12-16). The list is plain code and is not read from the gateway.

## Left to the builder

- The search method of the suggestion, within the aims, the bound and the determinism rule.
- Request size limits (proposed: 500 parties per check, 200 new parties per apply, 200 rows per uploaded
  list).
- The exact Spanish wording, the timeline's drawing, the animation of moves.
- Whether the existing in-app conflict helpers are kept for instant marks while a check is in flight; the
  engine's answer is the one shown once it arrives.
- The order of delivery. Proposed, one pull request each: (1) contract, ADR-0030 and conformance cases for
  check, extended apply and the email rule; (2) the check route and the suggestion; (3) extended apply and
  the email rule; (4) the worksheet with the device draft, problems and fixes, with Add party; (5) the
  timeline and the entry points; (6) the assistant's client tools; (7) Add a list (file, photo or pasted
  text, read by the assistant), with each file type tried against a real gateway key.

## Calls made here that the owner has not seen

1. "Suggest tables" may move any booked party of the day that is not pinned or seated, not only the ones
   added in the plan, because guests are not told their table. Fewest moves is the second aim.
   It never leaves a party that had a valid table without one.
2. The worksheet shows the whole day under service headings; the service chips only narrow the view.
3. A stay-only change sends no email.
4. Drafts are deleted after 7 days without an edit, when their date passes, and at sign-out.
5. The assistant edits the draft without a per-step approval; only Apply needs the person.
6. The ordinary modify route stops emailing on a table-only change, to match the plan.
7. The timeline is part of the first version on tablet and desktop, and a second tab on phones.
8. When not everyone fits, the suggestion follows Seat first: the biggest groups, unless the person chose
   most guests or most parties. (Decided by the owner, 2026-12-16.)
9. A table picked by hand, or named for a new party, pins that party by itself.
10. With an overbooking allowance set, parties without a table are allowed up to it and do not block Apply.
11. Undo after Apply asks once more when it would email a guest again; emails are not held back to wait
    for a possible Undo.
12. A party with no zone may be given joined tables from different rooms, as an ordinary booking can today.
13. From a list, the model may only hand back rows through `reportGuestList`; the app matches table names
    and re-checks times and numbers itself.
14. Requests that carry a list are sent only to providers with zero data retention.
15. Contact details on a list are not taken into the plan (they are still in the file the model reads).
16. The review table stays even though the model answers through a tool: the tool guarantees the shape of
    the answer, not that a photo was read correctly.

## As built

- **Words on screen.** The worksheet uses the words of the rest of the app (`apps/web/src/i18n/README.md`), not those of
  this document: "Save changes" for Apply, "{count} changes not saved" for the draft, "Visit" for the stay, "No table",
  and "problem" for a conflict.
- **The list tool** gives `guests` and `time` as null when the list does not show them, names tables in an array
  (`tableNames`), and has `forDate` for a day the person asked for. That day comes first, then the open plan's, then
  the one the list states.
- **Add a list** has its own route, `POST /v1/venues/{venueId}/assistant/guest-list`, so it needs no chat. It answers
  with what was read and writes nothing. Pasted text is sent as a text file.
- **Zero data retention** is asked for in every assistant request that carries a file, the chat's included, because
  the app cannot know beforehand that a file is a guest list. The gateway grants it only to accounts with a paid plan or
  bought credits. On any other, a file is refused with a message.
- **In the check of the list**, a party that is already on the day starts unticked, a table name the restaurant does not
  have is said and left empty, and a row without guests or a time keeps the list from being added until it is filled in or
  unticked.
- **Not tried with a real gateway key**: which file types each model takes, whether each has a provider with zero
  retention, and how well real lists are read.
